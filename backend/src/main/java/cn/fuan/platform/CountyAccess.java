package cn.fuan.platform;

import cn.fuan.platform.AuthService.Actor;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import java.util.regex.Pattern;

final class CountyAccess {
    private CountyAccess(){}
    private static final Set<String> USERS=Set.of("farmer","cooperative","buyer","supplier","machine","team","protection","warehouse","processor");
    private static final Pattern SENSITIVE=Pattern.compile("[\\p{Cc}\\p{Cf}]|(?i)xqq?1-|://|@|[0-9]{11,}|1[3-9][0-9][ ._-]?[0-9]{4}[ ._-]?[0-9]{4}");
    static boolean center(Actor a){return "center_admin".equals(a.role())&&a.admin();}
    static Actor reader(HttpServletRequest request){
        var a=AccessFilter.actor(request);
        if(!center(a)&&!USERS.contains(a.role()))throw ApiError.forbidden();
        return a;
    }
    static Actor manager(HttpServletRequest request){
        var a=reader(request);
        if(!center(a))throw ApiError.forbidden();
        return a;
    }
    static void fields(Map<String,Object> b,String... names){
        if(!Set.of(names).equals(b.keySet()))throw ApiError.invalid("请核对必填字段，不要提交额外信息");
    }
    static String text(Map<String,Object> b,String key,int min,int max){
        if(!(b.get(key) instanceof String raw)||raw.length()>max||raw.strip().length()<min||SENSITIVE.matcher(raw).find())
            throw ApiError.invalid("请核对"+key+"的长度，避免填写联系方式、卡号或链接");
        return raw.strip();
    }
    static String choice(Map<String,Object> b,String key,String... choices){
        if(!(b.get(key) instanceof String v)||!Set.of(choices).contains(v))throw ApiError.invalid("请核对"+key);
        return v;
    }
    static void checkVersion(HttpServletRequest r,Object current){
        if(WriteService.version(r)!=((Number)current).intValue())throw ApiError.conflict("内容已更新，请刷新后重试");
    }
    static void query(HttpServletRequest r,String... allowed){
        if(!Set.of(allowed).containsAll(r.getParameterMap().keySet())||
            r.getParameterMap().values().stream().anyMatch(v->v.length!=1))
            throw ApiError.invalid("查询参数不正确");
    }
}
