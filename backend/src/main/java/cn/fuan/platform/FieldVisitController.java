package cn.fuan.platform;

import cn.fuan.platform.AuthService.Actor;
import cn.fuan.platform.FieldVisitRules.Observation;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.Timestamp;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import static cn.fuan.platform.FieldVisitRules.*;

/** 田间线索与回访。仅登记文本，绝不发起呼叫、开药或推算配方。 */
@RestController
@RequestMapping("/api/v1/field-visits")
public class FieldVisitController {
    private final JdbcTemplate db;
    private final WriteService writes;
    private final PageQuery pages;

    public FieldVisitController(JdbcTemplate db,WriteService writes,PageQuery pages) {
        this.db=db; this.writes=writes; this.pages=pages;
    }

    private static final String HANDLER_ROLE="i.role_id IN ('team','protection','family','cooperative')";
    private static final String HANDLER_JOIN="""
        FROM xq_identities i
        JOIN xq_accounts a ON a.id=i.account_id
        JOIN xq_subjects s ON s.id=i.subject_id AND s.center_id=i.center_id
        WHERE i.status='approved' AND a.status='active' AND i.center_id=? AND
        """+HANDLER_ROLE;
    private static final String COLUMNS="""
        v.id,v.subject_id AS "subjectId",v.plot_id AS "plotId",p.name AS "plotName",
        v.device_id AS "deviceId",v.started_at AS "startedAt",v.ended_at AS "endedAt",
        v.segments,v.flow_liters AS "flowLiters",r.version,r.status,r.reason,r.consent,
        r.assignee_id AS "assigneeId",a.display_name AS "handler",s.name AS "org",r.source,r.note,
        r.products::text AS products,
        (SELECT jsonb_agg(jsonb_build_object('at',h.created_at,'action',h.action_label,
                      'quote',CASE WHEN h.action IN ('ingest','resolve','voice','reopen') THEN h.note END,
                      'rows',CASE WHEN h.action IN ('resolve','voice') THEN h.products END) ORDER BY h.version)::text
           FROM xq_field_visit_revisions h WHERE h.visit_id=v.id AND h.version<=r.version) AS history
        """;
    // 先选择当前版本，再判定访问权。禁止拿过去的派单或同意记录筛选当前列表。
    private static final String JOIN="""
        FROM xq_field_visits v
        JOIN xq_plots p ON p.id=v.plot_id AND p.center_id=v.center_id AND p.subject_id=v.subject_id
        JOIN LATERAL (SELECT rev.* FROM xq_field_visit_revisions rev
                        WHERE rev.visit_id=v.id ORDER BY rev.version DESC LIMIT 1) r ON true
        LEFT JOIN xq_identities i ON i.id=r.assignee_id AND i.center_id=v.center_id AND i.status='approved'
        LEFT JOIN xq_accounts a ON a.id=i.account_id AND a.status='active'
        LEFT JOIN xq_subjects s ON s.id=i.subject_id AND s.center_id=i.center_id
        WHERE v.center_id=?
        """;
    private static final String VISIBLE="""
        AND ((? AND v.subject_id=?) OR
            (r.consent AND (? OR (? AND r.assignee_id=? AND a.id IS NOT NULL))))
        """;
    private static Object[] scope(Actor actor) {
        return new Object[]{actor.centerId(),ownerRole(actor),actor.subjectId(),actor.admin(),
                HANDLERS.contains(actor.role()),actor.identityId()};
    }

    long pendingCount(Actor actor) {
        // 完全复用回访列表的最新版本及可见性条件，不读取回访文本。
        return db.queryForObject("SELECT count(*) "+JOIN+VISIBLE+
                " AND r.consent AND r.status IN ('pending','assigned')",Long.class,scope(actor));
    }

    Map<String,Object> visitImpact(Actor actor,int days) {
        var args=new ArrayList<>(Arrays.asList(scope(actor)));
        args.add(days);
        return db.queryForMap("""
            SELECT count(*) AS visits,
                   count(*) FILTER (WHERE r.status IN ('pending','assigned')) AS unresolved,
                   count(*) FILTER (WHERE r.status='unknown') AS unknown,
                   count(*) FILTER (WHERE r.status='recorded' AND jsonb_array_length(r.products)>0) AS documented
            """+JOIN+VISIBLE+"""
            AND r.consent AND v.created_at>=CURRENT_TIMESTAMP-?::integer*interval '24 hours'
            AND v.created_at<=CURRENT_TIMESTAMP
            """,args.toArray());
    }

    private static String display(Object name,Object org) {
        if(name==null) return null;
        // 目录仅使用显示名，既不查询登录名、电话，也不转发含手机号的自填名称。
        String result=name.equals(org)?name.toString():name+" · "+org;
        return result.replaceAll("[^\\p{Nd}]","").length()>=7 ? "服务人员" : result;
    }

    private Map<String,Object> project(Actor actor,Map<String,Object> row) {
        row.put("actions",actions(actor,row));
        boolean viewEvidence=owner(actor,row) || actor.admin();
        row.remove("subjectId");
        row.put("assigneeName",display(row.remove("handler"),row.remove("org")));
        row.put("products",writes.deserialize((String)row.get("products")));
        // 经办人仅获历史动作摘要；持有人和授权范围内的管理员可以对照各版原话及分桶明细。
        var history=(List<?>)writes.deserialize((String)row.get("history"));
        row.put("history",history.stream().map(item->{
            var entry=(Map<?,?>)item;
            var label=new StringBuilder(entry.get("action").toString());
            if(viewEvidence) {
                if(entry.get("quote") instanceof String quote && !quote.isEmpty()) label.append(" · ").append(quote);
                if(entry.get("rows") instanceof List<?> items) for(Object product:items) {
                    var detail=(Map<?,?>)product;
                    label.append(" ｜ ").append(detail.get("batch")).append(" · ").append(detail.get("name"))
                            .append(" ").append(detail.get("amount")).append(detail.get("unit"))
                            .append(" · 本桶加水 ").append(detail.get("waterLiters")).append(" L");
                }
            }
            return Map.of("at",entry.get("at"),"action",label.toString());
        }).toList());
        return row;
    }

    @GetMapping
    public Object list(HttpServletRequest request) {
        Actor actor=AccessFilter.actor(request);
        Map<String,Object> page=pages.fetch(request,COLUMNS,JOIN+VISIBLE,"v.started_at DESC,v.id",scope(actor));
        for(Object item:(List<?>)page.get("items")) {
            @SuppressWarnings("unchecked") Map<String,Object> row=(Map<String,Object>)item;
            project(actor,row);
        }
        return ApiSupport.envelope(page,request);
    }

    private static final String RULES="""
        SELECT DISTINCT ON (g.plot_id,g.device_id) g.id,g.version,g.enabled,g.plot_id AS "plotId",
               p.name AS "plotName", g.device_id AS "deviceId",g.assignee_id AS "assigneeId",
               a.display_name AS handler,s.name AS org
          FROM xq_field_visit_rules g JOIN xq_plots p ON p.id=g.plot_id
          LEFT JOIN xq_identities i ON i.id=g.assignee_id AND i.status='approved'
          LEFT JOIN xq_accounts a ON a.id=i.account_id AND a.status='active'
          LEFT JOIN xq_subjects s ON s.id=i.subject_id
         WHERE g.center_id=? AND g.subject_id=?
        """;
    private static final String RULE_ORDER=" ORDER BY g.plot_id,g.device_id,g.version DESC";

    private Map<String,Object> projectRule(Map<String,Object> row) {
        row.put("assigneeName",display(row.remove("handler"),row.remove("org")));
        return row;
    }

    @GetMapping("/rules")
    public Object rules(HttpServletRequest request) {
        Actor actor=AccessFilter.actor(request);
        if(!ownerRole(actor)) throw ApiError.forbidden();
        var list=db.queryForList(RULES+RULE_ORDER,actor.centerId(),actor.subjectId());
        return ApiSupport.envelope(list.stream().map(this::projectRule).toList(),request);
    }

    @PostMapping("/rules")
    @Transactional
    public Object rule(@RequestBody Map<String,Object> body,HttpServletRequest request) {
        Actor actor=AccessFilter.actor(request);
        if(!ownerRole(actor)) throw ApiError.forbidden();
        String plot=text(body,"plotId",64),device=text(body,"deviceId",128);
        boolean enabled=ApiSupport.bool(body,"enabled");
        String id=(String)writes.write(request,body,enabled?"field-visit.rule.enable":"field-visit.rule.disable",()->{
            // 与上报的共享锁配对，保证新规则从明确的事务边界生效。
            var plots=db.queryForList("SELECT status FROM xq_plots WHERE center_id=? AND subject_id=? AND id=? FOR UPDATE",
                    String.class,actor.centerId(),actor.subjectId(),plot);
            if(plots.isEmpty()) throw ApiError.missing();
            if(enabled && !Set.of("pending","verified").contains(plots.getFirst())) throw ApiError.conflict("该地块不可授权");
            var found=db.queryForList(RULES+" AND g.plot_id=? AND g.device_id=?"+RULE_ORDER,
                    actor.centerId(),actor.subjectId(),plot,device);
            var old=found.isEmpty()?null:found.getFirst();
            int prior=old==null?0:(int)old.get("version");
            if(old==null && (!enabled || request.getHeader("If-Match")!=null)) throw ApiError.conflict("持续授权尚未建立");
            if(old!=null && WriteService.version(request)!=prior) throw ApiError.conflict("持续授权已更新，请刷新后重试");
            String ruleId=old==null?ApiSupport.id():(String)old.get("id");
            String handler=enabled?text(body,"assigneeId",64):(String)old.get("assigneeId");
            if(enabled) validateHandler(actor.centerId(),handler);
            db.update("""
                INSERT INTO xq_field_visit_rules(id,center_id,subject_id,plot_id,device_id,version,owner_identity_id,assignee_id,enabled)
                VALUES(?,?,?,?,?,?,?,?,?)
                """,ruleId,actor.centerId(),actor.subjectId(),plot,device,prior+1,actor.identityId(),handler,enabled);
            return ruleId;
        });
        var saved=db.queryForList(RULES+" AND g.id=?"+RULE_ORDER,actor.centerId(),actor.subjectId(),id);
        if(saved.isEmpty()) throw ApiError.missing();
        return ApiSupport.envelope(projectRule(saved.getFirst()),request);
    }

    private void validateHandler(String center,String id) {
        if(db.queryForList("SELECT i.id "+HANDLER_JOIN+" AND i.id=? FOR SHARE OF i,a",String.class,center,id).isEmpty())
            throw ApiError.invalid("请选用本中心已批准的服务身份");
    }

    private String autoAssign(String visitId,String center,String subject,Observation obs) {
        if(obs.noDischarge()) return null;
        // 必须先取最新版本再验证开关与双方身份，不能回退到已撤销、已替换的旧规则。
        var active=db.queryForList("""
            SELECT g.id,g.version,g.assignee_id
            FROM (SELECT * FROM xq_field_visit_rules WHERE center_id=? AND subject_id=? AND plot_id=? AND device_id=?
                  ORDER BY version DESC LIMIT 1) g
            JOIN xq_identities o ON o.id=g.owner_identity_id AND o.subject_id=g.subject_id
            JOIN xq_accounts oa ON oa.id=o.account_id AND oa.status='active'
            JOIN xq_identities i ON i.id=g.assignee_id AND i.center_id=g.center_id
            JOIN xq_accounts a ON a.id=i.account_id AND a.status='active'
            WHERE g.enabled AND o.role_id IN ('farmer','cooperative') AND o.status='approved' AND i.status='approved' AND
            """+HANDLER_ROLE+" FOR SHARE OF o,oa,i,a",center,subject,obs.plotId(),obs.deviceId());
        if(active.isEmpty()) return null;
        var rule=active.getFirst();
        db.update("INSERT INTO xq_field_visit_rule_matches(visit_id,rule_id,rule_version) VALUES(?,?,?)",
                visitId,rule.get("id"),rule.get("version"));
        return (String)rule.get("assignee_id");
    }

    @GetMapping("/handlers")
    public Object handlers(HttpServletRequest request) {
        Actor actor=AccessFilter.actor(request);
        if(!actor.admin() && !ownerRole(actor)) throw ApiError.forbidden();
        var rows=db.queryForList("SELECT i.id,i.role_id AS role,a.display_name AS handler,s.name AS org "+
                HANDLER_JOIN+" ORDER BY i.role_id,i.id",actor.centerId());
        for(var row:rows) row.put("name",display(row.remove("handler"),row.remove("org")));
        return ApiSupport.envelope(rows,request);
    }

    private Map<String,Object> read(Actor actor,String id,boolean initialReceipt) {
        List<Object> arguments=new ArrayList<>(Arrays.asList(scope(actor)));
        arguments.add(id);
        List<Map<String,Object>> rows=db.queryForList("SELECT "+COLUMNS+JOIN+VISIBLE+" AND v.id=?",arguments.toArray());
        // 管理员提交线索的首次回执只涉及本人提交的原始信息，不授予查询权。
        if(rows.isEmpty() && initialReceipt && actor.admin())
            rows=db.queryForList("SELECT "+COLUMNS+JOIN+" AND v.id=? AND v.created_by=? AND r.version=1",
                    actor.centerId(),id,actor.identityId());
        if(rows.isEmpty()) throw ApiError.missing();
        return rows.getFirst();
    }

    @GetMapping("/{id}")
    public Object one(@PathVariable String id,HttpServletRequest request) {
        Actor actor=AccessFilter.actor(request);
        return ApiSupport.envelope(project(actor,read(actor,id,false)),request);
    }

    @PostMapping
    @Transactional
    public Object create(@RequestBody Map<String,Object> body,HttpServletRequest request) {
        Actor actor=AccessFilter.actor(request);
        if(!actor.admin() && !ownerRole(actor)) throw ApiError.forbidden();
        Observation obs=Observation.parse(body);
        // 幂等表只存指针，每次重试重新授权，撤销/改派后不得靠重试拿到旧回执。
        String id=(String)writes.write(request,body,"field-visit.ingest",()->ingest(actor,obs,ApiSupport.id()));
        return ApiSupport.envelope(receipt(actor,id),request);
    }

    Map<String,Object> receipt(Actor actor,String id) {
        return project(actor,read(actor,id,true));
    }

    String ingest(Actor actor,Observation obs,String id) {
        return ingest(actor,obs,id,obs.flowLiters()!=null);
    }

    String ingest(Actor actor,Observation obs,String id,boolean measured) {
        List<String> owners=db.queryForList("""
            SELECT subject_id FROM xq_plots
            WHERE center_id=? AND id=? AND status IN ('verified','pending')
              AND (? OR subject_id=?) FOR SHARE
            """,String.class,actor.centerId(),obs.plotId(),actor.admin(),actor.subjectId());
        if(owners.isEmpty()) throw ApiError.missing();
        TrackerBindings.lock(db,obs.deviceId());
        if(!db.queryForList("""
            SELECT 1 FROM xq_tracker_reports WHERE plot_id=? AND device_id=? AND event_id=?
            """,obs.plotId(),obs.deviceId(),obs.eventId()).isEmpty())
            throw ApiError.conflict("该事件编号已用于设备直报");
        int count=db.update("""
            INSERT INTO xq_field_visits(id,center_id,subject_id,plot_id,device_id,event_id,started_at,ended_at,segments,flow_liters,clue,created_by)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(center_id,plot_id,device_id,event_id) DO NOTHING
            """,id,actor.centerId(),owners.getFirst(),obs.plotId(),obs.deviceId(),obs.eventId(),Timestamp.from(obs.startedAt()),
                Timestamp.from(obs.endedAt()),obs.segments(),obs.flowLiters(),obs.clue(),actor.identityId());
        if(count==0) {
            var found=db.queryForList("""
                SELECT id FROM xq_field_visits WHERE center_id=? AND plot_id=? AND device_id=? AND event_id=?
                    AND started_at=? AND ended_at=? AND segments=? AND flow_liters IS NOT DISTINCT FROM ?::numeric AND clue=?
                """,String.class,actor.centerId(),obs.plotId(),obs.deviceId(),obs.eventId(),Timestamp.from(obs.startedAt()),
                    Timestamp.from(obs.endedAt()),obs.segments(),obs.flowLiters(),obs.clue());
            if(found.isEmpty()) throw ApiError.conflict("同一设备事件编号已存在，原始线索不可覆盖");
            return found.getFirst();
        }
        // 重复事件复用旧回执。仅新线索按当时设备状态检查并关联版本。
        TrackerBindings.match(db,actor.centerId(),owners.getFirst(),id,obs,measured);
        String handler=autoAssign(id,actor.centerId(),owners.getFirst(),obs);
        String label=handler!=null?"依据持续授权自动指派":obs.noDischarge()?"无出液，按路过归档":"登记设备线索";
        append(actor,id,1,"ingest",label,handler!=null?"assigned":obs.noDischarge()?"passage":"blocked",
                handler!=null,handler,"device",obs.hint(),obs.clue(),List.of(),"");
        return id;
    }

    private void append(Actor actor,String id,int version,String action,String label,String status,boolean consent,
                        String assignee,String source,String reason,String note,Object products,String correction) {
        db.update("""
            INSERT INTO xq_field_visit_revisions(center_id,visit_id,version,actor_identity_id,action,action_label,status,
                consent,assignee_id,source,reason,note,products,correction_note)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?::jsonb,?)
            """,actor.centerId(),id,version,actor.identityId(),action,label,status,consent,assignee,source,reason,
                note,writes.serialize(products),correction);
    }

    @PostMapping("/{id}/{action}")
    @Transactional
    public Object change(@PathVariable String id,@PathVariable String action,
                         @RequestBody Map<String,Object> body,HttpServletRequest request) {
        Actor actor=AccessFilter.actor(request);
        if(!ACTIONS.contains(action)) throw ApiError.missing();
        int expected=WriteService.version(request);
        writes.write(request,body,"field-visit."+action,()->{
            revise(actor,id,expected,action,body);
            return id;
        });
        return ApiSupport.envelope(project(actor,read(actor,id,false)),request);
    }

    void revise(Actor actor,String id,int expected,String action,Map<String,Object> body) {
        // 先锁定同一原始事件，再重新查询最新版本。两个同版本请求最多一个成功。
        if(db.queryForList("SELECT id FROM xq_field_visits WHERE center_id=? AND id=? FOR UPDATE",
                String.class,actor.centerId(),id).isEmpty()) throw ApiError.missing();
        var current=read(actor,id,false);
        if(!Objects.equals(current.get("version"),expected)) throw ApiError.conflict("线索已更新，请刷新后再操作");
        if(!actions(actor,current).contains(action)) throw ApiError.forbidden();
        String status=(String)current.get("status"),assignee=(String)current.get("assigneeId");
        String source=(String)current.get("source"),note=(String)current.get("note");
        String reason=(String)current.get("reason"),correction="",label;
        Object products=writes.deserialize((String)current.get("products"));
        boolean consent=(boolean)current.get("consent");
        switch(action) {
            case "consent" -> {
                boolean enabled=ApiSupport.bool(body,"enabled");
                if(enabled==consent) throw ApiError.conflict("授权状态未改变");
                consent=enabled;
                status=enabled?"pending":"blocked";
                assignee=null;
                label=enabled?"持有人同意回访":"持有人撤回授权，解除指派";
            }
            case "assign" -> {
                String target=text(body,"assigneeId",64);
                validateHandler(actor.centerId(),target);
                if(target.equals(assignee)) throw ApiError.conflict("该负责人已在处理");
                label=assignee==null?"指派回访负责人":"改派回访负责人";
                assignee=target;
                status="assigned";
            }
            case "voice","resolve" -> {
                String outcome=text(body,"outcome",12);
                if(!CLOSED.contains(outcome)) throw ApiError.invalid("请选择已记录、未知或非喷洒");
                note=note(body,false);
                products=products(body.get("products"),outcome);
                boolean voice=action.equals("voice"),uncertain=outcome.equals("unknown");
                source=voice?"voice":"manual";
                if(!voice || !uncertain) status=outcome;
                reason=uncertain?(voice?"口述信息不足，继续核实":"信息不足，保留未知"):
                        outcome.equals("passage")?"已核对为非喷洒":"已记录回访原话与分桶明细";
                label=(voice?"口述整理":"人工回访")+" · "+reason;
            }
            case "reopen" -> {
                correction=note(body,false);
                status=consent?"pending":"blocked";
                assignee=null;
                label="提出更正，保留原始版本";
                reason="更正待核实";
                source="manual";
                note=correction;
                products=List.of();
            }
            default -> throw ApiError.missing();
        }
        append(actor,id,expected+1,action,label,status,consent,assignee,source,reason,note,products,correction);
    }
}
