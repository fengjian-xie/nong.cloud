package cn.fuan.platform;

import cn.fuan.platform.AuthService.Actor;
import cn.fuan.platform.FieldVisitRules.Observation;
import jakarta.servlet.http.HttpServletRequest;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

/** 围栏仅供业务判定，不修改地块登记面积。原始轨迹仅在本次请求内使用。 */
@RestController
@RequestMapping("/api/v1/plots/{id}/fence")
public class PlotFenceController {
    private final JdbcTemplate db;
    private final WriteService writes;
    private final FieldVisitController visits;

    public PlotFenceController(JdbcTemplate db,WriteService writes,FieldVisitController visits) {
        this.db=db;
        this.writes=writes;
        this.visits=visits;
    }

    Map<String,Object> fence(String center,String subject,String plot,Integer version) {
        var rows=db.queryForList("""
            SELECT plot_id AS "plotId",version,coordinate_system AS "coordinateSystem",boundary::text AS boundary,
                   area_square_meters AS "areaSquareMeters",area_square_meters*0.0015 AS "areaMu",
                   altitude_meters AS "altitudeMeters",altitude_source AS "altitudeSource",enabled
            FROM xq_plot_fences WHERE center_id=? AND subject_id=? AND plot_id=? AND (?::integer IS NULL OR version=?)
            ORDER BY version DESC LIMIT 1
            """,center,subject,plot,version,version);
        if(rows.isEmpty()) return null;
        var row=rows.getFirst();
        row.put("boundary",writes.deserialize((String)row.get("boundary")));
        return row;
    }

    private static void validate(Map<String,Object> body,HttpServletRequest request,int prior,boolean save) {
        if(!"GCJ-02".equals(body.get("coordinateSystem"))) throw ApiError.invalid("请使用 GCJ-02 坐标");
        if(prior==0 && request.getHeader("If-Match")!=null) throw ApiError.conflict("该地块尚未建立围栏，请刷新后重试");
        if(prior>0 && (save || request.getHeader("If-Match")!=null) && WriteService.version(request)!=prior)
            throw ApiError.conflict("地块围栏已更新，请刷新后确认边界");
    }

    @GetMapping
    @Transactional
    public Object get(@PathVariable String id,HttpServletRequest request) {
        Actor actor=AccessFilter.actor(request);
        String subject=PlotAccess.authorize(db,actor,id,false);
        return ApiSupport.envelope(fence(actor.centerId(),subject,id,null),request);
    }

    @PutMapping
    @Transactional
    public Object save(@PathVariable String id,@RequestBody Map<String,Object> body,HttpServletRequest request) {
        Actor actor=AccessFilter.actor(request);
        String subject=PlotAccess.authorize(db,actor,id,true);
        // 幂等表只保存版本引用，不额外复制边界。每次回放重新校验身份和地块归属。
        Integer version=(Integer)writes.write(request,body,"plot.fence.save",()->{
            var current=fence(actor.centerId(),subject,id,null);
            int previous=current==null?0:(int)current.get("version");
            validate(body,request,previous,true);
            boolean enabled=ApiSupport.bool(body,"enabled");
            var ring=PlotFenceGeometry.polygon(body.get("boundary"));
            var area=PlotFenceGeometry.area(ring);
            var altitude=body.get("altitudeMeters")==null?null:PlotFenceGeometry.decimal(
                    body.get("altitudeMeters"),"海拔","-12000","100000",6);
            String source=ApiSupport.optional(body,"altitudeSource",200);
            if(source.indexOf(0)>=0 || (altitude!=null && source.isBlank()))
                throw ApiError.invalid("请填写海拔来源");
            db.update("""
                INSERT INTO xq_plot_fences(center_id,subject_id,plot_id,version,coordinate_system,boundary,
                      area_square_meters,altitude_meters,altitude_source,enabled,actor_identity_id)
                VALUES(?,?,?,?,'GCJ-02',?::jsonb,?,?,?,?,?)
                """,actor.centerId(),subject,id,previous+1,writes.serialize(ring),area,altitude,source,enabled,actor.identityId());
            return previous+1;
        });
        return ApiSupport.envelope(fence(actor.centerId(),subject,id,version),request);
    }

    @PostMapping("/evaluate")
    @Transactional
    public Object evaluate(@PathVariable String id,@RequestBody Map<String,Object> body,HttpServletRequest request) {
        Actor actor=AccessFilter.actor(request);
        String subject=PlotAccess.authorize(db,actor,id,false);
        boolean report=ApiSupport.bool(body,"report");
        if(report) actor.require("plots.write");
        @SuppressWarnings("unchecked")
        var receipt=(Map<String,Object>)writes.write(request,body,report?"plot.fence.report":"plot.fence.evaluate",()->{
            var current=fence(actor.centerId(),subject,id,null);
            if(current==null || !Boolean.TRUE.equals(current.get("enabled"))) throw ApiError.conflict("请先绘制并启用地块围栏");
            int version=(int)current.get("version");
            validate(body,request,version,false);
            var ring=PlotFenceGeometry.polygon(current.get("boundary"));
            var result=PlotFenceGeometry.evaluate(ring,body.get("points"));
            var summary=result.summary();
            if(report && result.hasDuration()) {
                var obs=new Observation(id,FieldVisitRules.text(body,"deviceId",128),FieldVisitRules.text(body,"eventId",128),
                        result.start(),result.end(),result.segments(),result.liters(),"围栏轨迹估算，实际作业待核实");
                String visitId=reportVisit(actor,obs,result,version);
                summary.put("visitId",visitId);
            }
            return summary;
        });
        var response=new LinkedHashMap<>(receipt);
        String visitId=(String)response.remove("visitId");
        response.put("visit",visitId==null?null:visits.receipt(actor,visitId));
        return ApiSupport.envelope(response,request);
    }

    String reportVisit(Actor actor,Observation obs,PlotFenceGeometry.Evaluation result,int version) {
        String id=obs.plotId();
        String generated=ApiSupport.id();
        String visitId=visits.ingest(actor,obs,generated,result.measured());
        if(visitId.equals(generated)) {
            db.update("""
                INSERT INTO xq_plot_fence_reports(visit_id,plot_id,fence_version,sample_hash,inside_count)
                VALUES(?,?,?,?,?)
                """,visitId,id,version,result.hash(),result.count());
        } else if(db.queryForList("""
            SELECT visit_id FROM xq_plot_fence_reports
            WHERE visit_id=? AND plot_id=? AND fence_version=? AND sample_hash=?
            """,String.class,visitId,id,version,result.hash()).isEmpty()) {
            throw ApiError.conflict("同一设备事件已使用其他轨迹或围栏版本登记");
        }
        return visitId;
    }
}
