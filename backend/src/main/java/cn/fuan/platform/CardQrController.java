package cn.fuan.platform;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

/** A printed locator can only link one receipt through the authenticated purchase flow. */
@RestController
@RequestMapping("/api/v1")
public class CardQrController {
    private final JdbcTemplate db;
    private final WriteService writes;
    public CardQrController(JdbcTemplate db,WriteService writes){this.db=db;this.writes=writes;}

    // Never issue a printed copy of an NFC secret with only the prefix changed, or vice versa.
    // Serialize concurrent issuances across both channels and different cards without sending raw tags to SQL.
    static void requireIndependent(JdbcTemplate db,String token,boolean printed){
        String random=token.substring(token.indexOf('-')+1);
        db.query("SELECT pg_advisory_xact_lock(hashtextextended(?,0))",rs->{},AuthService.hash("card-issuance|"+random));
        String other=AuthService.hash((printed?"XQ1-":"XQQ1-")+random);
        String lookup=printed?"SELECT 1 FROM xq_card_tag_history WHERE tag_digest=?":
                              "SELECT 1 FROM xq_card_qr_history WHERE tag_digest=?";
        if(!db.queryForList(lookup,other).isEmpty())throw ApiError.conflict("请生成独立的全新标识");
    }

    @PutMapping("/cards/{id}/qr")
    public Object issue(@PathVariable String id,@RequestBody Map<String,Object> b,HttpServletRequest request){
        var a=AccessFilter.actor(request);
        a.require("cards.manage");
        if(!b.keySet().equals(Set.of("tag")) || !(b.get("tag") instanceof String token)
                || !token.matches("XQQ1-[0-9a-f]{48}"))throw ApiError.invalid("请使用独立生成的农事卡二维码标识");
        String digest=AuthService.hash(token);
        return ApiSupport.envelope(writes.write(request,Map.of("digest",digest),"card.qr.bind",()->{
            int version=WriteService.version(request);
            var rows=db.queryForList("SELECT status,version,binding_version FROM xq_cards WHERE center_id=? AND id=? FOR UPDATE",
                a.centerId(),id);
            if(rows.isEmpty())throw ApiError.missing();
            var card=rows.getFirst();
            if(!"active".equals(card.get("status")))throw ApiError.conflict("挂失或停用的卡不能登记二维码");
            if(!Objects.equals(card.get("version"),version))throw ApiError.conflict("卡片已更新，请刷新核对");
            requireIndependent(db,token,true);
            int count=db.update("""
                INSERT INTO xq_card_qr_history(tag_digest,center_id,card_id,binding_version,actor_identity_id)
                VALUES(?,?,?,?,?) ON CONFLICT(tag_digest) DO NOTHING
                """,digest,a.centerId(),id,card.get("binding_version"),a.identityId());
            if(count!=1)throw ApiError.conflict("此二维码已登记，请生成全新标识");
            db.update("UPDATE xq_cards SET version=version+1 WHERE center_id=? AND id=?",a.centerId(),id);
            return Map.of("id",id,"version",version+1,"registered",true);
        }),request);
    }

    static Map<String,Object> lockCard(JdbcTemplate db,String center,String digest,boolean printed){
        String source=printed?"xq_card_qr_history":"xq_card_tags";
        var found=db.queryForList("SELECT c.id,c.subject_id,c.binding_version FROM xq_cards c JOIN "+source+"""
             t ON t.card_id=c.id WHERE c.center_id=? AND c.status='active' AND t.tag_digest=? FOR SHARE OF c
            """,center,digest);
        if(found.size()!=1)throw ApiError.invalid("农事卡无效或已失效");
        var card=found.getFirst();
        // Re-read after the card lock: rotation may have committed while this request waited.
        var current=db.queryForList("SELECT tag_digest FROM "+source+" WHERE card_id=? AND binding_version=?"+
                (printed?" ORDER BY issuance DESC LIMIT 1":""),String.class,card.get("id"),card.get("binding_version"));
        if(current.size()!=1 || !digest.equals(current.getFirst()))throw ApiError.invalid("农事卡绑定已失效");
        return card;
    }
}
