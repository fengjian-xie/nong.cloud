package cn.fuan.platform;

import cn.fuan.platform.AuthService.Actor;
import cn.fuan.platform.FieldVisitRules.Observation;
import jakarta.servlet.http.HttpServletRequest;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

/** 每份凭证严格限定单个地块和设备，只用于发送定位批次。没有用户会话或读取权限。 */
@RestController
@RequestMapping("/api/v1")
public class TrackerCredentialController {
    private final JdbcTemplate db;
    private final WriteService writes;
    private final PlotFenceController fences;
    private final SecureRandom random=new SecureRandom();
    private static final String ROUTE="/plots/{id}/trackers/{deviceId}/credential";

    public TrackerCredentialController(JdbcTemplate db,WriteService writes,PlotFenceController fences) {
        this.db=db;
        this.writes=writes;
        this.fences=fences;
    }

    static ApiError unauthorized() {
        return new ApiError(401,"XQ-DEVICE-401","设备凭证缺失或无效，请联系中心管理员");
    }

    // 只读当前版本。定位器一经停用，旧凭证即使以后重新启用也不能复活。
    private static final String ACTIVE="""
        c.token_hash IS NOT NULL AND c.expires_at>clock_timestamp()
        AND NOT EXISTS (SELECT 1 FROM xq_plot_trackers t
            WHERE t.plot_id=c.plot_id AND t.device_id=c.device_id AND t.version>=c.tracker_version AND NOT t.enabled)
        AND i.status='approved' AND a.status='active'
        AND EXISTS (SELECT 1 FROM xq_role_permissions rp WHERE rp.role_id=i.role_id AND rp.permission='center.manage')
        AND NOT EXISTS (WITH RECURSIVE ancestors AS (
            SELECT id,parent_id,status FROM xq_centers WHERE id=c.center_id
            UNION ALL SELECT p.id,p.parent_id,p.status FROM xq_centers p JOIN ancestors h ON h.parent_id=p.id)
            SELECT 1 FROM ancestors WHERE status<>'active')
        """;

    private static final String LATEST="""
        FROM (SELECT * FROM xq_tracker_credentials WHERE plot_id=? AND device_id=? ORDER BY version DESC LIMIT 1) c
        JOIN xq_identities i ON i.id=c.actor_identity_id AND i.center_id=c.center_id
        JOIN xq_accounts a ON a.id=i.account_id
        """;

    private Map<String,Object> current(String plot,String device) {
        var rows=db.queryForList("""
            SELECT c.plot_id AS "plotId",c.device_id AS "deviceId",c.version,c.expires_at AS "expiresAt",
                   c.created_at AS "createdAt",
            """+"("+ACTIVE+") AS enabled "+LATEST,plot,device);
        return rows.isEmpty()?null:rows.getFirst();
    }

    private Map<String,Object> authorize(Actor actor,String plot,String device,boolean edit) {
        if(!actor.admin()) throw ApiError.forbidden();
        String subject=PlotAccess.authorize(db,actor,plot,edit);
        var rows=db.queryForList("""
            SELECT version,enabled,subject_id FROM xq_plot_trackers
            WHERE center_id=? AND subject_id=? AND plot_id=? AND device_id=? ORDER BY version DESC LIMIT 1
            """,actor.centerId(),subject,plot,device);
        if(rows.isEmpty()) throw ApiError.missing();
        return rows.getFirst();
    }

    @GetMapping(ROUTE)
    @Transactional
    public Object get(@PathVariable String id,@PathVariable String deviceId,HttpServletRequest request) {
        authorize(AccessFilter.actor(request),id,deviceId,false);
        return ApiSupport.envelope(current(id,deviceId),request);
    }

    @PostMapping(ROUTE)
    @Transactional
    public Object issue(@PathVariable String id,@PathVariable String deviceId,
                        @RequestBody Map<String,Object> body,HttpServletRequest request) {
        Actor actor=AccessFilter.actor(request);
        var tracker=authorize(actor,id,deviceId,true);
        boolean enabled=ApiSupport.bool(body,"enabled");
        // 明文仅存在于本次成功签发的返回值。幂等重试只返回当前状态，遗失需重新签发。
        var once=new AtomicReference<String>();
        writes.write(request,body,enabled?"tracker.credential.issue":"tracker.credential.revoke",()->{
            var old=current(id,deviceId);
            int version=old==null?0:(int)old.get("version");
            if(old==null && (!enabled || request.getHeader("If-Match")!=null)) throw ApiError.conflict("尚未签发设备凭证");
            if(old!=null && WriteService.version(request)!=version) throw ApiError.conflict("设备凭证已变更，请刷新状态");
            String hash=null;
            Integer days=null;
            if(enabled) {
                if(!Boolean.TRUE.equals(tracker.get("enabled"))) throw ApiError.conflict("请先启用该定位器");
                days=PlotFenceGeometry.decimal(body.get("validDays"),"有效天数","1","365",0).intValueExact();
                byte[] bytes=new byte[32];
                random.nextBytes(bytes);
                once.set("xqt_"+Base64.getUrlEncoder().withoutPadding().encodeToString(bytes));
                hash=AuthService.hash(once.get());
            }
            db.update("""
                INSERT INTO xq_tracker_credentials(center_id,subject_id,plot_id,device_id,tracker_version,
                       version,token_hash,expires_at,actor_identity_id)
                VALUES(?,?,?,?,?,?,?,clock_timestamp()+?::integer*interval '24 hours',?)
                """,actor.centerId(),tracker.get("subject_id"),id,deviceId,tracker.get("version"),
                    version+1,hash,days,actor.identityId());
            return version+1;
        });
        var result=current(id,deviceId);
        result.put("token",once.get());
        return ApiSupport.envelope(result,request);
    }

    private record Scope(String plot,String device,String subject,int credential,int tracker,boolean sensor,Actor issuer) {}

    private Scope authenticate(HttpServletRequest request) {
        String token=AccessFilter.token(request);
        if(token==null || !token.matches("xqt_[A-Za-z0-9_-]{43}")) throw unauthorized();
        String hash=AuthService.hash(token);
        // 与定位器启停、凭证轮换、围栏重画按相同顺序锁地块。随后重新核实最新凭证和签发人权限。
        var matches=db.queryForList("""
            SELECT c.plot_id,c.device_id FROM xq_tracker_credentials c
            JOIN xq_plots p ON p.id=c.plot_id AND p.center_id=c.center_id AND p.subject_id=c.subject_id
            WHERE c.token_hash=? AND p.status IN ('pending','verified') FOR SHARE OF p
            """,hash);
        if(matches.isEmpty()) throw unauthorized();
        String plot=(String)matches.getFirst().get("plot_id"),device=(String)matches.getFirst().get("device_id");
        TrackerBindings.lock(db,device);
        var valid=db.queryForList("""
            SELECT c.subject_id,c.version,c.center_id,i.account_id,i.id,i.subject_id AS issuer_subject,
                   i.role_id,a.person_id,tracker.version AS tracker_version,tracker.flow_sensor
            """+LATEST+"""
            JOIN LATERAL (SELECT version,enabled,flow_sensor FROM xq_plot_trackers
                WHERE plot_id=c.plot_id AND device_id=c.device_id ORDER BY version DESC LIMIT 1) tracker ON tracker.enabled
            WHERE c.token_hash=? AND
            """+ACTIVE+" FOR SHARE OF i,a",plot,device,hash);
        if(valid.isEmpty()) throw unauthorized();
        var row=valid.getFirst();
        // 审计归属签发机构，身份只在本事务内用于写入该地块线索，不写入用户会话。
        Actor issuer=new Actor((String)row.get("account_id"),(String)row.get("person_id"),(String)row.get("id"),
                (String)row.get("center_id"),(String)row.get("issuer_subject"),(String)row.get("role_id"),Set.of("center.manage"));
        return new Scope(plot,device,(String)row.get("subject_id"),(int)row.get("version"),
                (int)row.get("tracker_version"),(boolean)row.get("flow_sensor"),issuer);
    }

    private static Integer battery(Map<String,Object> body) {
        return body.get("tagBatteryPct")==null?null:PlotFenceGeometry.decimal(
                body.get("tagBatteryPct"),"标签剩余电量","0","100",0).intValueExact();
    }

    private Map<String,Object> recordHeartbeat(Scope scope,String event,String source,Integer battery) {
        var rows=db.queryForList("""
            SELECT event_id AS "eventId",received_at AS "lastSeenAt",tag_battery_pct AS "tagBatteryPct"
            FROM xq_tracker_heartbeats WHERE plot_id=? AND device_id=? AND source=? AND event_id=?
            """,scope.plot,scope.device,source,event);
        if(!rows.isEmpty()) {
            var row=rows.getFirst();
            if(!Objects.equals(row.get("tagBatteryPct"),battery)) throw ApiError.conflict("同一事件的标签电量不一致");
            row.put("duplicate",true);
            return row;
        }
        return db.queryForMap("""
            INSERT INTO xq_tracker_heartbeats(plot_id,device_id,source,event_id,credential_version,tracker_version,tag_battery_pct)
            VALUES(?,?,?,?,?,?,?) RETURNING event_id AS "eventId",received_at AS "lastSeenAt",
                 tag_battery_pct AS "tagBatteryPct",false AS duplicate
            """,scope.plot,scope.device,source,event,scope.credential,scope.tracker,battery);
    }

    @PostMapping("/device/trackers/heartbeat")
    @Transactional
    public Object heartbeat(@RequestBody Map<String,Object> body,HttpServletRequest request) {
        Scope scope=authenticate(request);
        if(!Set.of("eventId","tagBatteryPct").containsAll(body.keySet()))
            throw ApiError.invalid("心跳只接受事件编号及可选的标签剩余电量");
        String event=FieldVisitRules.text(body,"eventId",128);
        return ApiSupport.envelope(recordHeartbeat(scope,event,"heartbeat",battery(body)),request);
    }

    @PostMapping("/device/trackers/report")
    @Transactional
    public Object report(@RequestBody Map<String,Object> body,HttpServletRequest request) {
        Scope scope=authenticate(request);
        if(!Set.of("coordinateSystem","eventId","points","tagBatteryPct").containsAll(body.keySet()))
            throw ApiError.invalid("设备上报只接受坐标系、事件编号、采样点和可选的标签剩余电量");
        if(!"GCJ-02".equals(body.get("coordinateSystem"))) throw ApiError.invalid("请使用 GCJ-02 坐标");
        String event=FieldVisitRules.text(body,"eventId",128);
        Integer battery=battery(body);
        var samples=PlotFenceGeometry.samples(body.get("points"));
        var old=db.queryForList("""
            SELECT r.sample_hash,r.result::text AS result,h.tag_battery_pct FROM xq_tracker_reports r
            LEFT JOIN xq_tracker_heartbeats h ON h.plot_id=r.plot_id AND h.device_id=r.device_id
                  AND h.source='report' AND h.event_id=r.event_id
            WHERE r.plot_id=? AND r.device_id=? AND r.event_id=?
            """,scope.plot,scope.device,event);
        if(!old.isEmpty()) {
            var row=old.getFirst();
            if(!AuthService.hash(samples.toString()).equals(row.get("sample_hash")) || !Objects.equals(row.get("tag_battery_pct"),battery))
                throw ApiError.conflict("该事件已使用不同轨迹或标签电量上报");
            @SuppressWarnings("unchecked")
            var saved=(Map<String,Object>)writes.deserialize((String)row.get("result"));
            saved.put("duplicate",true);
            return ApiSupport.envelope(saved,request);
        }
        if(!scope.sensor && samples.values().stream().anyMatch(point->point.ml()!=null))
            throw ApiError.invalid("该定位器未接流量计，请将流量留空");
        var fence=fences.fence(scope.issuer.centerId(),scope.subject,scope.plot,null);
        if(fence==null || !Boolean.TRUE.equals(fence.get("enabled"))) throw ApiError.conflict("请先启用地块围栏");
        int version=(int)fence.get("version");
        var result=PlotFenceGeometry.evaluate(PlotFenceGeometry.polygon(fence.get("boundary")),samples);
        if(!db.queryForList("""
            SELECT 1 FROM xq_field_visits WHERE plot_id=? AND device_id=? AND event_id=?
            """,scope.plot,scope.device,event).isEmpty()) throw ApiError.conflict("该事件编号已经登记");
        String visit=null;
        if(result.hasDuration()) {
            var obs=new Observation(scope.plot,scope.device,event,result.start(),result.end(),result.segments(),
                    result.liters(),"定位器直报，实际作业待核实");
            visit=fences.reportVisit(scope.issuer,obs,result,version);
        }
        var response=result.summary();
        response.put("eventId",event);
        response.put("reported",visit!=null);
        response.put("duplicate",false);
        recordHeartbeat(scope,event,"report",battery);
        db.update("""
            INSERT INTO xq_tracker_reports(plot_id,device_id,event_id,credential_version,tracker_version,fence_version,
                        sample_hash,result,visit_id) VALUES(?,?,?,?,?,?,?,?::jsonb,?)
            """,scope.plot,scope.device,event,scope.credential,scope.tracker,version,result.hash(),writes.serialize(response),visit);
        db.update("""
            INSERT INTO xq_audit_logs(id,center_id,actor_id,identity_id,action,object_id,trace_id)
            VALUES(?,?,?,?,'tracker.device.report',?,?)
            """,ApiSupport.id(),scope.issuer.centerId(),scope.issuer.accountId(),scope.issuer.identityId(),visit,
                request.getAttribute("traceId"));
        return ApiSupport.envelope(response,request);
    }
}
