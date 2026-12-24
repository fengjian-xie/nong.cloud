package cn.fuan.platform;

import cn.fuan.platform.AuthService.Actor;
import cn.fuan.platform.FieldVisitRules.Observation;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** 仅在本机联调数据和回访样例同时显式启用时添加五条独立样例。 */
@Component @Profile("local") @Order(200)
public class LocalFieldVisitDemo implements ApplicationRunner {
    private final JdbcTemplate db;
    private final FieldVisitController visits;
    private final boolean enabled;

    public LocalFieldVisitDemo(JdbcTemplate db,FieldVisitController visits,
                               @Value("${xq.local-bootstrap}") boolean bootstrap,
                               @Value("${XQ_VISIT_DEMO:false}") boolean demo) {
        this.db=db; this.visits=visits; this.enabled=bootstrap && demo;
    }

    @Override @Transactional
    public void run(ApplicationArguments args) {
        if(!enabled) return;
        var identities=db.queryForList("""
            SELECT i.id FROM xq_identities i JOIN xq_accounts a ON a.id=i.account_id
            WHERE i.center_id='local-fuan' AND i.status='approved' AND a.status='active'
              AND ((i.id='identity-farmer' AND i.subject_id='subject-farmer' AND i.role_id='farmer' AND a.id='local-farmer')
                OR (i.id='identity-provider' AND i.subject_id='subject-team' AND i.role_id='team' AND a.id='local-provider'))
            """,String.class);
        if(identities.size()!=2) return;
        Actor owner=new Actor("local-farmer","person-farmer","identity-farmer","local-fuan","subject-farmer","farmer",Set.of());
        List<BigDecimal> flows=Arrays.asList(new BigDecimal("12.6"),new BigDecimal("20.1"),BigDecimal.ZERO,null,new BigDecimal("6.7"));
        for(int index=0;index<flows.size();index++) {
            String number="0"+(index+1),id="visit-demo-"+number,plot="plot-visit-demo-"+number;
            if(db.update("""
                INSERT INTO xq_plots(id,center_id,subject_id,name,area_mu,crop,address,status)
                VALUES(?,'local-fuan','subject-farmer',?,1.5,'葡萄','本地回访演示地块，非真实地址','verified')
                ON CONFLICT (id) DO NOTHING
                """,plot,"葡萄园"+number+"号地")==0) continue;
            Instant start=Instant.parse("2026-08-29T07:00:00Z").minusSeconds(index*3600L);
            Observation obs=new Observation(plot,"DEMO-"+number,"demo-event-"+number,start,start.plusSeconds(900),
                    index==0?3:1,flows.get(index),index==3?"仅有购买线索，实际用途待核实。":"");
            visits.ingest(owner,obs,id);
            if(index==0 || index==1 || index==3) visits.revise(owner,id,1,"consent",Map.of("enabled",true));
            if(index==0) visits.revise(owner,id,2,"assign",Map.of("assigneeId","identity-provider"));
            if(index==1) visits.revise(owner,id,2,"voice",Map.of("outcome","recorded",
                "note","这是回访演示，用两个编号的桶分开做了记录。","products",List.of(
                Map.of("batch","01","name","示例甲","amount",2,"unit","g","waterLiters",10),
                Map.of("batch","02","name","示例乙","amount",1,"unit","mL","waterLiters",11))));
        }
    }
}
