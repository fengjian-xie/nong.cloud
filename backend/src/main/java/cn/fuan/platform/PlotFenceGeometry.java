package cn.fuan.platform;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.*;

/** 单地块、单环、不跨日界线。与地图前端一致，以经纬度平面判定边界，球面积分估算面积。 */
final class PlotFenceGeometry {
    private static final double EARTH_RADIUS = 6378137d;
    private static final int MAX_POINTS = 10000;
    record Point(BigDecimal lat,BigDecimal lng) {}
    record Sample(Point position,Long ml) {}
    record Evaluation(int count,int segments,BigDecimal liters,Instant start,Instant end,String hash,boolean measured) {
        boolean hasDuration() { return count>1 && end.isAfter(start); }
        Map<String,Object> summary() {
            var value=new LinkedHashMap<String,Object>();
            value.put("insideCount",count);
            value.put("segments",segments);
            value.put("flowLiters",liters);
            value.put("startedAt",start==null?null:start.toString());
            value.put("endedAt",end==null?null:end.toString());
            return value;
        }
    }

    static BigDecimal decimal(Object raw,String name,String min,String max,int scale) {
        if(!(raw instanceof Number value)) throw ApiError.invalid(name+"须为数值");
        BigDecimal n=new BigDecimal(value.toString()).stripTrailingZeros();
        if(n.scale()>scale || n.compareTo(new BigDecimal(min))<0 || n.compareTo(new BigDecimal(max))>0)
            throw ApiError.invalid(name+"超出有效范围或精度");
        return n.scale()<0?n.setScale(0):n;
    }
    private static Point point(Object raw) {
        if(!(raw instanceof Map<?,?> item)) throw ApiError.invalid("请输入经纬度点");
        return new Point(decimal(item.get("lat"),"纬度","-90","90",18),
                decimal(item.get("lng"),"经度","-180","180",18));
    }

    // 近共线时用原始小数精确判定，避免因浮点消减将边界点误判到地块外。
    private static int side(Point a,Point b,Point c) {
        double x1=b.lng.doubleValue()-a.lng.doubleValue(),y1=b.lat.doubleValue()-a.lat.doubleValue();
        double x2=c.lng.doubleValue()-a.lng.doubleValue(),y2=c.lat.doubleValue()-a.lat.doubleValue();
        double cross=x1*y2-y1*x2;
        if(Math.abs(cross)>1e-12*(Math.abs(x1)+Math.abs(y1)+Math.abs(x2)+Math.abs(y2)))
            return cross>0?1:-1;
        return b.lng.subtract(a.lng).multiply(c.lat.subtract(a.lat))
                .compareTo(b.lat.subtract(a.lat).multiply(c.lng.subtract(a.lng)));
    }
    private static boolean between(Point a,Point b,Point p) {
        return p.lng.compareTo(a.lng)*p.lng.compareTo(b.lng)<=0 && p.lat.compareTo(a.lat)*p.lat.compareTo(b.lat)<=0;
    }
    private static boolean intersects(Point a,Point b,Point c,Point d) {
        int s1=side(a,b,c),s2=side(a,b,d),s3=side(c,d,a),s4=side(c,d,b);
        return (s1*s2<0 && s3*s4<0) || (s1==0 && between(a,b,c)) || (s2==0 && between(a,b,d))
            || (s3==0 && between(c,d,a)) || (s4==0 && between(c,d,b));
    }

    static List<Point> polygon(Object raw) {
        if(!(raw instanceof List<?> items) || items.size()<3 || items.size()>129) throw ApiError.invalid("围栏需 3 到 128 个顶点");
        var points=new ArrayList<Point>();
        for(Object item:items) points.add(point(item));
        if(points.getFirst().equals(points.getLast())) points.removeLast();
        int n=points.size();
        if(n<3 || n>128 || new HashSet<>(points).size()!=n) throw ApiError.invalid("围栏需 3 到 128 个不同顶点");
        for(int i=0;i<n;i++) {
            Point a=points.get(i),b=points.get((i+1)%n),c=points.get((i+2)%n);
            if(a.lng.subtract(b.lng).abs().compareTo(BigDecimal.valueOf(180))>=0)
                throw ApiError.invalid("地块边界不得跨越日界线");
            if(side(a,b,c)==0 && !between(a,c,b)) throw ApiError.invalid("围栏存在折返重叠边");
            for(int j=i+2;j<n;j++) {
                if(i==0 && j==n-1) continue;
                if(intersects(a,b,points.get(j),points.get((j+1)%n))) throw ApiError.invalid("围栏边界自交或重叠，请重新绘制");
            }
        }
        return List.copyOf(points);
    }

    static BigDecimal area(List<Point> ring) {
        double reference=Math.sin(Math.toRadians(ring.getFirst().lat.doubleValue()));
        double sum=0;
        Point old=ring.getLast();
        for(Point next:ring) {
            double delta=Math.toRadians(next.lng.subtract(old.lng).doubleValue());
            sum+=delta*(Math.sin(Math.toRadians(old.lat.doubleValue()))-reference
                      +Math.sin(Math.toRadians(next.lat.doubleValue()))-reference);
            old=next;
        }
        BigDecimal square=BigDecimal.valueOf(Math.abs(sum)*EARTH_RADIUS*EARTH_RADIUS/2).setScale(4,RoundingMode.HALF_UP);
        if(square.signum()<=0) throw ApiError.invalid("围栏面积过小或为零");
        return square;
    }

    static boolean contains(List<Point> ring,Point p) {
        boolean inside=false;
        Point a=ring.getLast();
        for(Point b:ring) {
            boolean above=a.lat.compareTo(p.lat)>0;
            if(above!=(b.lat.compareTo(p.lat)>0)) {
                int cross=side(a,b,p);
                if(cross==0) return true;
                if(above ? cross<0 : cross>0) inside=!inside;
            } else if(a.lat.compareTo(p.lat)==0 && b.lat.compareTo(p.lat)==0 && between(a,b,p)) return true;
            else if(a.equals(p) || b.equals(p)) return true;
            a=b;
        }
        return inside;
    }

    static NavigableMap<Instant,Sample> samples(Object raw) {
        if(!(raw instanceof List<?> items) || items.isEmpty() || items.size()>MAX_POINTS)
            throw ApiError.invalid("每次请提交 1 到 10000 个定位点");
        var samples=new TreeMap<Instant,Sample>();
        for(Object item:items) {
            Point p=point(item);
            @SuppressWarnings("unchecked") Map<String,Object> data=(Map<String,Object>)item;
            Instant at=ApiSupport.instant(data,"at");
            if(at.isBefore(Instant.parse("0001-01-01T00:00:00Z")) || at.isAfter(Instant.parse("9999-12-31T23:59:59.999999Z")))
                throw ApiError.invalid("采样时间超出支持范围");
            Long ml=data.get("ml")==null?null:decimal(data.get("ml"),"毫升增量","0","999999999999999",0).longValueExact();
            var sample=new Sample(p,ml);
            Sample prior=samples.putIfAbsent(at,sample);
            if(prior!=null && !sample.equals(prior)) throw ApiError.invalid("同一时刻存在不同采样，请先核实");
        }
        return samples;
    }

    static Evaluation evaluate(List<Point> ring,Object raw) {
        return evaluate(ring,samples(raw));
    }

    static Evaluation evaluate(List<Point> ring,NavigableMap<Instant,Sample> samples) {
        boolean previousInside=false,unknown=false,measured=false;
        int count=0,segments=0;
        Instant start=null,end=null;
        BigDecimal total=BigDecimal.ZERO;
        for(var entry:samples.entrySet()) {
            Sample sample=entry.getValue();
            if(!contains(ring,sample.position)) { previousInside=false; continue; }
            Instant time=entry.getKey();
            if(end!=null && time.isAfter(end.plusSeconds(600))) throw ApiError.invalid("相邻入栏采样间隔超过 10 分钟，请分次提交");
            if(start==null) start=time;
            end=time;
            count++;
            if(!previousInside) segments++;
            previousInside=true;
            if(sample.ml==null) unknown=true;
            else { measured=true; total=total.add(BigDecimal.valueOf(sample.ml,3)); }
        }
        BigDecimal liters=(unknown||count==0)?null:FieldVisitRules.number(total,"总流量",false);
        return new Evaluation(count,segments,liters,start,end,AuthService.hash(samples.toString()),measured);
    }
}
