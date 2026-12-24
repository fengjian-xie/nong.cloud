package cn.fuan.platform;

import java.io.IOException;
import java.nio.file.*;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.*;
import org.springframework.core.io.Resource;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.config.annotation.*;
import org.springframework.web.servlet.resource.PathResourceResolver;

@Configuration @Profile("production")
public class ProductionWeb implements WebMvcConfigurer {
    private final Path web;
    public ProductionWeb(@Value("${XQ_WEB_ROOT:./web}") String path){web=Path.of(path).toAbsolutePath().normalize();}
    @Override public void addResourceHandlers(ResourceHandlerRegistry registry) {
        if(!Files.isRegularFile(web.resolve("index.html")))throw new IllegalStateException("XQ_WEB_ROOT 缺少前端构建产物");
        registry.addResourceHandler("/**").addResourceLocations(web.toUri().toString()).resourceChain(false)
          .addResolver(new PathResourceResolver(){
              @Override protected Resource getResource(String path,Resource location) throws IOException{
                if(path.startsWith("api/")||path.startsWith("."))return null;
                Resource hit=super.getResource(path,location);
                if(hit!=null&&hit.isReadable()&&!hit.getFile().isDirectory())return hit;
                if(path.contains(".")||path.startsWith("assets/")||path.startsWith("brand/"))return null;
                return super.getResource("index.html",location);
              }
          });
    }
}
@RestController @Profile("production")
class ProductionMapKey {
    @GetMapping("/api/v1/maps/browser")
    public Object map(@Value("${XQ_MAP_BROWSER_KEY:}") String key,jakarta.servlet.http.HttpServletRequest req){
        AccessFilter.actor(req);
        return ApiSupport.envelope(Map.of("key",key),req);
    }
    @GetMapping(value="/",produces="text/html") public Resource index(@Value("${XQ_WEB_ROOT:./web}")String path){
        return new org.springframework.core.io.FileSystemResource(Path.of(path,"index.html"));
    }
}
