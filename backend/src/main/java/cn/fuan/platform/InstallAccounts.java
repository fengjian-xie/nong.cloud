package cn.fuan.platform;

import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.*;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Optional private, operator-controlled provisioning manifest. Never creates sample business data. */
@Component @Profile("production")
public class InstallAccounts implements ApplicationRunner {
    private final JdbcTemplate db; private final AuthService auth; private final TransactionTemplate tx;
    private final Environment env;
    public InstallAccounts(JdbcTemplate db, AuthService auth, PlatformTransactionManager manager, Environment env){
        this.db=db;this.auth=auth;this.tx=new TransactionTemplate(manager);this.env=env;
    }
    record Account(String username,String name,String role,String password,String openid){}
    record Manifest(String centerId,String name,String countyCode,List<Account> accounts){}
    @Override public void run(ApplicationArguments args) throws Exception {
        if(Arrays.asList(env.getActiveProfiles()).contains("local")||env.getProperty("xq.local-bootstrap",Boolean.class,false)
                ||!env.getProperty("xq.cookie-secure",Boolean.class,true))
            throw new IllegalStateException("生产配置不能启用本地测试或非安全 Cookie");
        String file=env.getProperty("XQ_INSTALL_FILE","");
        if(file.isEmpty()||!Files.isRegularFile(Path.of(file))){
            if(db.queryForObject("SELECT count(*) FROM xq_accounts",Integer.class)==0)throw new IllegalStateException("首次部署需提供 XQ_INSTALL_FILE");
            return;
        }
        Manifest m;
        try { m=new ObjectMapper().readValue(Files.readAllBytes(Path.of(file)),Manifest.class); }
        catch(Exception ignored){throw new IllegalStateException("初始账号文件无法解析，请检查格式");}
        if(m.centerId()==null||!m.centerId().matches("[a-zA-Z0-9_-]{3,60}")||m.name()==null||m.name().isBlank()||m.name().length()>120||
           m.countyCode()==null||!m.countyCode().matches("[0-9]{6}")||m.accounts()==null||m.accounts().isEmpty())
           throw new IllegalStateException("请检查初始中心和账号");
        tx.executeWithoutResult(t->{
            db.execute("SELECT pg_advisory_xact_lock(761052311)");
            db.update("INSERT INTO xq_centers(id,name,county_code) VALUES(?,?,?) ON CONFLICT DO NOTHING",m.centerId(),m.name(),m.countyCode());
            if(db.queryForObject("SELECT count(*) FROM xq_centers WHERE id=? AND name=? AND county_code=? AND status='active'",Integer.class,m.centerId(),m.name(),m.countyCode())!=1)
                throw new IllegalStateException("已有中心与安装配置不符，未修改");
            if(db.queryForObject("SELECT count(*) FROM xq_identities WHERE center_id=?",Integer.class,m.centerId())==0){
                for(String role:db.queryForList("SELECT id FROM xq_roles",String.class))permission(role,"help.create","application.create","messages.read");
                for(String role:List.of("farmer","cooperative"))permission(role,"plots.read","plots.write","records.read","records.write","services.request","cards.read","cards.configure","cards.request","cards.loss");
                for(String role:List.of("team","machine","protection"))permission(role,"services.claim","services.read");
                permission("support","help.manage");permission("content_admin","news.manage");
                permission("center_admin","center.manage","plots.read","plots.write","plots.verify","records.read","records.write","services.read","help.manage","news.manage","identities.manage","cards.read","cards.manage","audit.read");
            }
            Set<String> usernames=new HashSet<>();
            for(Account a:m.accounts()){
                if(a==null||a.username()==null||!a.username().matches("[a-zA-Z0-9][a-zA-Z0-9._-]{2,63}")||!usernames.add(a.username())||
                   a.name()==null||a.name().isBlank()||a.name().length()>100||a.role()==null||
                   db.queryForObject("SELECT count(*) FROM xq_roles WHERE id=?",Integer.class,a.role())!=1)
                    throw new IllegalStateException("初始账号、角色或名称无效");
                var existing=db.queryForList("SELECT id FROM xq_accounts WHERE username=?",String.class,a.username());
                String account;
                if(!existing.isEmpty()){
                    account=existing.getFirst();
                    if(db.queryForObject("SELECT count(*) FROM xq_identities WHERE center_id=? AND account_id=? AND role_id=?",Integer.class,m.centerId(),account,a.role())==0)
                        throw new IllegalStateException("账号已存在且角色或中心不同，未覆盖");
                }else{
                    if(a.password()==null||a.password().trim().length()<16||a.password().getBytes(StandardCharsets.UTF_8).length>72||!a.password().equals(a.password().trim()))
                        throw new IllegalStateException("新账号口令须至少 16 字符且不超过 72 字节");
                    String person=ApiSupport.id(),subject=ApiSupport.id();account=ApiSupport.id();
                    String kind=switch(a.role()){case "center_admin","support","content_admin" -> "center";case "farmer" -> "grower";case "team","protection","machine" -> "provider";default -> a.role();};
                    db.update("INSERT INTO xq_people(id) VALUES(?)",person);
                    db.update("INSERT INTO xq_accounts(id,person_id,username,password_hash,display_name) VALUES(?,?,?,?,?)",account,person,a.username(),auth.encode(a.password()),a.name());
                    db.update("INSERT INTO xq_subjects(id,center_id,name,kind) VALUES(?,?,?,?)",subject,m.centerId(),a.name(),kind);
                    db.update("INSERT INTO xq_identities(id,account_id,center_id,subject_id,role_id) VALUES(?,?,?,?,?)",ApiSupport.id(),account,m.centerId(),subject,a.role());
                }
                if(a.openid()!=null&&!a.openid().isBlank()){
                    String appid=env.getProperty("fuan.wechat.appid","");
                    if(appid.isBlank()||a.openid().length()>128)throw new IllegalStateException("微信绑定需要有效的应用与用户标识");
                    db.update("INSERT INTO xq_wechat_accounts(appid,openid,account_id) VALUES(?,?,?) ON CONFLICT DO NOTHING",appid,a.openid(),account);
                    if(!account.equals(db.queryForObject("SELECT account_id FROM xq_wechat_accounts WHERE appid=? AND openid=?",String.class,appid,a.openid())))
                        throw new IllegalStateException("微信身份已绑定其他账号");
                }
            }
            if(db.queryForObject("SELECT count(*) FROM xq_identities WHERE center_id=? AND role_id='center_admin' AND status='approved'",Integer.class,m.centerId())==0)
                throw new IllegalStateException("中心至少需要一位管理员");
        });
    }
    private void permission(String role,String... permissions){
        for(String p:permissions)db.update("INSERT INTO xq_role_permissions(role_id,permission) VALUES(?,?) ON CONFLICT DO NOTHING",role,p);
    }
}
