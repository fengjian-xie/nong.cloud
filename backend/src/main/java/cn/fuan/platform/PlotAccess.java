package cn.fuan.platform;

import cn.fuan.platform.AuthService.Actor;
import org.springframework.jdbc.core.JdbcTemplate;

/** 地块持有人与本中心管理员可管理围栏及定位器。首次保存和修改共用地块互斥锁。 */
final class PlotAccess {
    static String authorize(JdbcTemplate db,Actor actor,String id,boolean edit) {
        actor.require(edit?"plots.write":"plots.read");
        if(!actor.admin() && !FieldVisitRules.ownerRole(actor)) throw ApiError.forbidden();
        var owners=db.queryForList("""
            SELECT subject_id FROM xq_plots
              WHERE center_id=? AND id=? AND (? OR subject_id=?)
            """+(edit?" FOR UPDATE":" FOR SHARE"),String.class,actor.centerId(),id,actor.admin(),actor.subjectId());
        if(owners.isEmpty()) throw ApiError.missing();
        return owners.getFirst();
    }
}
