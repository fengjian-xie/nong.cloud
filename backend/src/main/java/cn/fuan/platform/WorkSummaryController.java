package cn.fuan.platform;

import cn.fuan.platform.AuthService.Actor;
import jakarta.servlet.http.HttpServletRequest;
import java.util.LinkedHashMap;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** 仅聚合当前身份可操作或有监管权限的任务，不传出行数据。 */
@RestController
public class WorkSummaryController {
    private final JdbcTemplate db;
    private final FieldVisitController visits;
    private final WorkflowController workflows;

    public WorkSummaryController(JdbcTemplate db,FieldVisitController visits,WorkflowController workflows) {
        this.db=db;
        this.visits=visits;
        this.workflows=workflows;
    }

    @GetMapping("/api/v1/impact-summary")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Object impact(HttpServletRequest request) {
        Actor actor=AccessFilter.actor(request);
        actor.require("center.manage");
        actor.require("trade.manage");
        String[] values=request.getParameterValues("days");
        if(values!=null && (values.length!=1 || !java.util.Set.of("7","30","90").contains(values[0])))
            throw ApiError.invalid("统计周期只支持7、30或90天");
        int days=values==null?30:Integer.parseInt(values[0]);
        var counts=new LinkedHashMap<String,Object>();
        counts.put("days",days);
        counts.putAll(visits.visitImpact(actor,days));
        counts.putAll(workflows.deliveryImpact(actor,days));
        return ApiSupport.envelope(counts,request);
    }

    @GetMapping("/api/v1/work-summary")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Object summary(HttpServletRequest request) {
        Actor actor=AccessFilter.actor(request);
        var counts=new LinkedHashMap<String,Object>();
        if(actor.admin() || FieldVisitRules.ownerRole(actor) || FieldVisitRules.HANDLERS.contains(actor.role()))
            counts.put("records",visits.pendingCount(actor));
        boolean provider=actor.permissions().contains("services.claim");
        boolean requester=actor.permissions().contains("services.request");
        if(provider || requester) {
            long didi=db.queryForObject("""
                SELECT count(*) FROM xq_work_orders w
                JOIN xq_service_requests s ON s.id=w.request_id AND s.center_id=w.center_id
                JOIN xq_plots p ON p.id=s.plot_id AND p.center_id=s.center_id
                WHERE w.center_id=? AND (
                    (? AND w.provider_id=? AND w.provider_subject_id=? AND w.status IN ('claimed','working'))
                    OR (? AND s.requester_id=? AND s.subject_id=? AND w.provider_person_id<>? AND w.status='submitted')
                )
                """,Long.class,actor.centerId(),provider,actor.accountId(),actor.subjectId(),
                    requester,actor.accountId(),actor.subjectId(),actor.personId());
            counts.put("didi",didi);
        }
        workflows.deliveryCounts(actor,counts);
        return ApiSupport.envelope(counts,request);
    }
}
