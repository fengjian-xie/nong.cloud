package cn.fuan.platform;

import cn.fuan.platform.FieldVisitRules.Observation;
import org.springframework.jdbc.core.JdbcTemplate;

/** 同一设备跨地块启用时，以所属主体为界。调用方先在同一事务中锁地块。 */
final class TrackerBindings {
    // 地块锁不能串行化不同地块并发争用同号定位器。设备事务锁覆盖首次启用的空记录间隙。
    static void lock(JdbcTemplate db,String device) {
        db.queryForList("SELECT pg_advisory_xact_lock(hashtextextended(?,13))",device);
    }

    static void checkOwner(JdbcTemplate db,String center,String subject,String device) {
        // 先选各地块最新一版，再过滤启用状态。全部停用后其他主体才可使用该设备。
        var conflicts=db.queryForList("""
            SELECT 1 FROM (
                SELECT DISTINCT ON (plot_id) center_id,subject_id,enabled
                FROM xq_plot_trackers WHERE device_id=? ORDER BY plot_id,version DESC
            ) t WHERE enabled AND (center_id<>? OR subject_id<>?) LIMIT 1
            """,device,center,subject);
        if(!conflicts.isEmpty()) throw ApiError.conflict("该定位器已在其他主体启用，请先解除原关联");
    }

    static void match(JdbcTemplate db,String center,String subject,String visit,Observation obs,boolean measured) {
        checkOwner(db,center,subject,obs.deviceId());
        var result=db.queryForList("""
            SELECT enabled,flow_sensor,version FROM xq_plot_trackers
            WHERE center_id=? AND subject_id=? AND plot_id=? AND device_id=? ORDER BY version DESC LIMIT 1
            """,center,subject,obs.plotId(),obs.deviceId());
        if(result.isEmpty()) return; // 保留未登记设备的模拟上报。
        var tracker=result.getFirst();
        if(!Boolean.TRUE.equals(tracker.get("enabled"))) throw ApiError.conflict("该地块的定位器已停用，请先启用再上报");
        if(measured && !Boolean.TRUE.equals(tracker.get("flow_sensor")))
            throw ApiError.invalid("该定位器未接流量计，请将流量留空");
        db.update("""
            INSERT INTO xq_tracker_visit_matches(visit_id,plot_id,device_id,tracker_version)
            VALUES(?,?,?,?)
            """,visit,obs.plotId(),obs.deviceId(),tracker.get("version"));
    }
}
