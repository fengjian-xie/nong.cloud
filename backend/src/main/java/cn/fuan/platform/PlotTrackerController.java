package cn.fuan.platform;

import cn.fuan.platform.AuthService.Actor;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/plots/{id}/trackers")
public class PlotTrackerController {
    private final JdbcTemplate db;
    private final WriteService writes;

    public PlotTrackerController(JdbcTemplate db,WriteService writes) {
        this.db=db;
        this.writes=writes;
    }

    // 挂失、注销或归属变化后不再显示卡片关联。任何回执都不能从历史版本恢复失效卡标识。
    private List<Map<String,Object>> trackers(Actor actor,String subject,String plot,String device,Integer version) {
        return db.queryForList("""
            SELECT DISTINCT ON (t.device_id) t.plot_id AS "plotId",t.device_id AS "deviceId",
                   t.tool_name AS "toolName",CASE WHEN ? THEN c.id END AS "cardId",t.flow_sensor AS "flowSensor",
                   t.enabled,t.version,h.received_at AS "lastSeenAt",h.tag_battery_pct AS "tagBatteryPct"
            FROM xq_plot_trackers t LEFT JOIN xq_cards c ON c.id=t.card_id AND c.center_id=t.center_id
                AND c.subject_id=t.subject_id AND c.status='active'
            LEFT JOIN LATERAL (SELECT received_at,tag_battery_pct FROM xq_tracker_heartbeats b
                WHERE b.plot_id=t.plot_id AND b.device_id=t.device_id ORDER BY received_at DESC LIMIT 1) h ON true
            WHERE t.center_id=? AND t.subject_id=? AND t.plot_id=?
                AND (?::varchar IS NULL OR t.device_id=?) AND (?::integer IS NULL OR t.version=?)
            ORDER BY t.device_id,t.version DESC
            """,actor.permissions().contains("cards.read"),actor.centerId(),subject,plot,device,device,version,version);
    }

    @GetMapping
    @Transactional
    public Object list(@PathVariable String id,HttpServletRequest request) {
        Actor actor=AccessFilter.actor(request);
        String subject=PlotAccess.authorize(db,actor,id,false);
        return ApiSupport.envelope(trackers(actor,subject,id,null,null),request);
    }

    @PutMapping("/{deviceId}")
    @Transactional
    public Object save(@PathVariable String id,@PathVariable String deviceId,
                       @RequestBody Map<String,Object> body,HttpServletRequest request) {
        Actor actor=AccessFilter.actor(request);
        String subject=PlotAccess.authorize(db,actor,id,true);
        if(!deviceId.matches("[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}"))
            throw ApiError.invalid("设备号须以字母或数字开头，仅支持字母、数字与 _ . : -，最多128字符");
        String tool=FieldVisitRules.text(body,"toolName",120);
        String card=body.get("cardId")==null?null:FieldVisitRules.text(body,"cardId",64);
        boolean sensor=ApiSupport.bool(body,"flowSensor"),enabled=ApiSupport.bool(body,"enabled");
        Integer version=(Integer)writes.write(request,body,enabled?"plot.tracker.enable":"plot.tracker.disable",()->{
            TrackerBindings.lock(db,deviceId);
            var current=trackers(actor,subject,id,deviceId,null);
            int prior=current.isEmpty()?0:(int)current.getFirst().get("version");
            if(prior==0 && request.getHeader("If-Match")!=null) throw ApiError.conflict("该地块尚未关联定位器，请刷新后重试");
            if(prior>0 && WriteService.version(request)!=prior) throw ApiError.conflict("定位器关联已变更，请刷新后重试");
            if(enabled) TrackerBindings.checkOwner(db,actor.centerId(),subject,deviceId);
            if(card!=null) {
                actor.require("cards.read");
                if(db.queryForList("""
                    SELECT id FROM xq_cards
                    WHERE center_id=? AND subject_id=? AND id=? AND status='active' FOR SHARE
                    """,actor.centerId(),subject,card).isEmpty())
                    throw ApiError.invalid("请选用该地块所属主体的有效农事卡，或取消卡片关联");
            }
            db.update("""
                INSERT INTO xq_plot_trackers(center_id,subject_id,plot_id,device_id,version,tool_name,
                       card_id,flow_sensor,enabled,actor_identity_id)
                VALUES(?,?,?,?,?,?,?,?,?,?)
                """,actor.centerId(),subject,id,deviceId,prior+1,tool,card,sensor,enabled,actor.identityId());
            return prior+1;
        });
        return ApiSupport.envelope(trackers(actor,subject,id,deviceId,version).getFirst(),request);
    }
}
