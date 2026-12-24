package cn.fuan.platform;

import java.util.Map;
import java.util.Objects;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

/** NDEF text is an opaque locator. A signed-in actor and an active binding are always required. */
@RestController @RequestMapping("/api/v1")
public class CardTagController {
    private final JdbcTemplate db;
    private final WriteService writes;
    public CardTagController(JdbcTemplate db,WriteService writes){ this.db=db; this.writes=writes; }
    private String digest(Map<String,Object> body){
        String token=ApiSupport.text(body,"tag",96);
        if(!token.matches("XQ1-[0-9a-f]{48}"))throw ApiError.invalid("请读取乡桥农事卡的 NDEF 文本标识");
        return AuthService.hash(token);
    }
    @PutMapping("/cards/{id}/tag")
    public Object bind(@PathVariable String id,@RequestBody Map<String,Object> body,HttpServletRequest r){
        var actor=AccessFilter.actor(r);actor.require("cards.manage");
        String hash=digest(body);
        return ApiSupport.envelope(writes.write(r,Map.of("digest",hash),"card.tag.bind",()->{
            var found=db.queryForList("SELECT id,status,version,binding_version FROM xq_cards WHERE id=? AND center_id=? FOR UPDATE",id,actor.centerId());
            if(found.isEmpty())throw ApiError.missing();
            var c=found.getFirst();
            if(!"active".equals(c.get("status")))throw ApiError.conflict("请先核实卡片状态");
            int version=WriteService.version(r);
            if(!Objects.equals(c.get("version"),version))throw ApiError.conflict("卡片资料已变化，请刷新");
            CardQrController.requireIndependent(db,ApiSupport.text(body,"tag",96),false);
            // 全局唯一摘要由数据库原子占位，轮换和挂失后旧标签也不可被另一张卡复用。
            int registered=db.update("""
                INSERT INTO xq_card_tag_history(tag_digest,card_id,binding_version,actor_identity_id)
                VALUES(?,?,?,?) ON CONFLICT(tag_digest) DO NOTHING
                """,hash,id,c.get("binding_version"),actor.identityId());
            if(registered!=1)throw ApiError.conflict("此标识已登记，请改用全新标识");
            db.update("INSERT INTO xq_card_tags(card_id,tag_digest,binding_version) VALUES(?,?,?) ON CONFLICT(card_id) DO UPDATE SET tag_digest=EXCLUDED.tag_digest,binding_version=EXCLUDED.binding_version,registered_at=CURRENT_TIMESTAMP",id,hash,c.get("binding_version"));
            db.update("UPDATE xq_cards SET version=version+1 WHERE id=?",id);
            return Map.of("id",id,"version",version+1,"registered",true);
        }),r);
    }
    @PostMapping("/cards/lookup-by-tag")
    public Object lookup(@RequestBody Map<String,Object> body,HttpServletRequest r){
        var actor=AccessFilter.actor(r);actor.require("cards.read");
        var results=db.queryForList("""
            SELECT c.id,c.version,c.status,c.binding_version AS "bindingVersion"
            FROM xq_cards c JOIN xq_card_tags t ON t.card_id=c.id AND t.binding_version=c.binding_version
            WHERE c.center_id=? AND (c.subject_id=? OR ?) AND c.status='active' AND t.tag_digest=?
            """,actor.centerId(),actor.subjectId(),actor.admin(),digest(body));
        if(results.isEmpty())throw ApiError.missing();
        return ApiSupport.envelope(results.getFirst(),r);
    }
}
