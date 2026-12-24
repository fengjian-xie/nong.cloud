package cn.fuan.platform;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import cn.fuan.platform.AuthService.Actor;

/** 设备只提供待核线索。每次人工回访都记录原话，不能从水量推断操作或用量。 */
final class FieldVisitRules {
    static final Set<String> HANDLERS = Set.of("family", "team", "cooperative", "protection");
    static final Set<String> ACTIONS = Set.of("consent", "assign", "resolve", "voice", "reopen");
    static final Set<String> OPEN = Set.of("pending", "assigned");
    static final Set<String> CLOSED = Set.of("recorded", "unknown", "passage");

    static boolean ownerRole(Actor actor) {
        return Set.of("farmer","cooperative").contains(actor.role());
    }

    static boolean owner(Actor actor, Map<String,Object> row) {
        return ownerRole(actor) && actor.subjectId().equals(row.get("subjectId"));
    }

    static List<String> actions(Actor actor, Map<String,Object> row) {
        String status=(String)row.get("status");
        boolean isOwner=owner(actor,row);
        boolean consent=Boolean.TRUE.equals(row.get("consent"));
        boolean manage=isOwner || actor.admin() && consent;
        boolean assigned=consent && HANDLERS.contains(actor.role()) && actor.identityId().equals(row.get("assigneeId"));
        List<String> result=new ArrayList<>();
        if(isOwner && (consent || status.equals("blocked"))) result.add("consent");
        if(consent && OPEN.contains(status)) {
            if(manage) result.add("assign");
            if(isOwner || assigned) result.add("resolve");
            if(manage) result.add("voice");
        }
        if(manage && CLOSED.contains(status)) result.add("reopen");
        return result;
    }

    static String text(Map<String,Object> body,String key,int limit) {
        String value=ApiSupport.text(body,key,limit);
        if(value.indexOf(0)>=0) throw ApiError.invalid(key+"含有无效字符");
        return value;
    }

    // 不 trim 农户原话，连同空白、换行一起封存。
    static String note(Map<String,Object> data,boolean optional) {
        Object value=data.get("note");
        if(value==null && optional) return "";
        if(!(value instanceof String quote) || quote.length()>4000 || quote.indexOf(0)>=0 || (!optional && quote.isBlank()))
            throw ApiError.invalid("请填写回访原话或更正原因，最多4000字");
        return quote;
    }

    static BigDecimal number(Object input,String field,boolean positive) {
        if(!(input instanceof Number n)) throw ApiError.invalid(field+"须为数值");
        BigDecimal value=new BigDecimal(n.toString()).stripTrailingZeros();
        if(value.signum()<0 || (positive && value.signum()==0) || value.scale()>6 || value.compareTo(new BigDecimal("999999999999.999999"))>0)
            throw ApiError.invalid(field+"数值无效，最多六位小数");
        return value.scale()<0 ? value.setScale(0) : value;
    }

    record Observation(String plotId,String deviceId,String eventId,Instant startedAt,Instant endedAt,
                       int segments,BigDecimal flowLiters,String clue) {
        static Observation parse(Map<String,Object> data) {
            String plot=text(data,"plotId",64),device=text(data,"deviceId",128),event=text(data,"eventId",128);
            Instant start=ApiSupport.instant(data,"startedAt"),end=ApiSupport.instant(data,"endedAt");
            if(!end.isAfter(start) || start.isBefore(Instant.parse("0001-01-01T00:00:00Z")) ||
                end.isAfter(Instant.parse("9999-12-31T23:59:59.999999Z"))) throw ApiError.invalid("开始和结束时间无效");
            int count;
            try { count=number(data.get("segments"),"segments",true).intValueExact(); }
            catch(ArithmeticException ex) { throw ApiError.invalid("轨迹段数应为正整数"); }
            BigDecimal flow=data.get("flowLiters")==null?null:number(data.get("flowLiters"),"flowLiters",false);
            return new Observation(plot,device,event,start,end,count,flow,note(data,true));
        }
        boolean noDischarge() { return flowLiters!=null && flowLiters.signum()==0; }
        String hint() {
            if(noDischarge()) return "流量为零，按路过归档";
            return flowLiters==null ? "流量未知，请回访核对作业" : "有出液线索，请核实实际用途";
        }
    }

    static List<Map<String,Object>> products(Object value,String outcome) {
        if(!(value instanceof List<?> items) || items.size()>100) throw ApiError.invalid("明细应为数组，最多100条");
        if(!outcome.equals("recorded")) {
            if(!items.isEmpty()) throw ApiError.invalid("未知或未喷洒时请留空产品明细");
            return List.of();
        }
        if(items.isEmpty()) throw ApiError.invalid("请核实产品、用量、单位、桶号及该桶实际加水量");
        List<Map<String,Object>> result=new ArrayList<>();
        Map<String,BigDecimal> waterByBatch=new HashMap<>();
        for(Object item:items) {
            if(!(item instanceof Map<?,?> fields)) throw ApiError.invalid("产品明细无效");
            // JSON 对象的键由 Jackson 解析为字符串，仅保存契约内字段。
            @SuppressWarnings("unchecked") Map<String,Object> product=(Map<String,Object>)fields;
            String name=text(product,"name",160),unit=text(product,"unit",2),batch=text(product,"batch",80);
            if(!Set.of("g","mL").contains(unit)) throw ApiError.invalid("单位须为 g 或 mL");
            BigDecimal amount=number(fields.get("amount"),"amount",true);
            BigDecimal water=number(fields.get("waterLiters"),"waterLiters",true);
            BigDecimal prior=waterByBatch.putIfAbsent(batch,water);
            if(prior!=null && prior.compareTo(water)!=0) throw ApiError.invalid("同一桶的加水量应一致");
            result.add(Map.of("name",name,"amount",amount,"unit",unit,"batch",batch,"waterLiters",water));
        }
        return List.copyOf(result);
    }
}
