package com.groupsync.modules.recommendation;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.integration.places.OsmPlacesClient;
import com.groupsync.integration.places.Place;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@Testcontainers(disabledWithoutDocker = true)
class PlaceDiscoveryTest {
    @Container
    static final GenericContainer<?> REDIS = new GenericContainer<>("redis:7.4").withExposedPorts(6379);

    @Test
    void deployedDiscoveryNeverSubstitutesSamplePlacesWhenRedisIsMissing() {
        var beans = new StaticListableBeanFactory();
        var discovery = new PlaceDiscovery(null, beans.getBeanProvider(StringRedisTemplate.class), new ObjectMapper(), "osm-live", true);
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> discovery.search("Cà phê"))
                .isInstanceOf(com.groupsync.exception.AppException.class);
    }

    @Test
    void cachesEquivalentRequestsAndKeepsDifferentCategoriesAndSourceFailureSeparate() throws Exception {
        var calls = new AtomicInteger();
        var provider = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        provider.createContext("/api/interpreter", exchange -> {
            try (exchange) {
                calls.incrementAndGet();
                String query = URLDecoder.decode(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8), StandardCharsets.UTF_8);
                String body = "{\"elements\":[]}";
                int status = 200;
                if (query.contains("^(cafe)$") && query.contains("around:10000,21.0287,105.8523")) {
                    body = """
                            {"elements":[
                              {"id":1,"type":"node","lat":21.0377,"lon":105.8523,"tags":{"name":"Cà phê A","amenity":"cafe","charge":"60000 VND"}},
                              {"id":2,"type":"way","center":{"lat":21.0467,"lon":105.8523},"tags":{"name":"Cà phê B","amenity":"cafe","fee":"no"}},
                              {"id":3,"type":"node","tags":{"name":"Cà phê thiếu tọa độ","amenity":"cafe"}}
                            ]}
                            """;
                } else if (query.contains("restaurant")) {
                    body = """
                            {"elements":[{"id":4,"type":"node","lat":21.03,"lon":105.86,"tags":{"name":"Quán ăn C","amenity":"restaurant"}}]}
                            """;
                } else if (query.contains("museum")) {
                    status = 429;
                }
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(status, bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        provider.start();
        var connection = new LettuceConnectionFactory(new RedisStandaloneConfiguration(REDIS.getHost(), REDIS.getMappedPort(6379)));
        connection.afterPropertiesSet();
        try {
            var redis = new StringRedisTemplate(connection);
            var beans = new StaticListableBeanFactory();
            beans.addBean("redis", redis);
            var json = new ObjectMapper();
            var adapter = new OsmPlacesClient(json, URI.create("http://127.0.0.1:" + provider.getAddress().getPort() + "/api/interpreter"), 3000, true);
            var discovery = new PlaceDiscovery(adapter, beans.getBeanProvider(StringRedisTemplate.class), json, "osm", true);

            var first = discovery.search("Cà phê");
            assertThat(discovery.search("Cà phê")).isEqualTo(first);
            assertThat(calls.get()).isEqualTo(1);
            assertThat(first.source()).isEqualTo("OpenStreetMap");
            assertThat(first.places()).extracting(Place::name).containsExactly("Cà phê A", "Cà phê B", "Cà phê thiếu tọa độ");
            assertThat(first.places().getFirst().estimatedCostVnd()).isEqualTo(60_000);
            assertThat(first.places().get(1).distanceKm()).isGreaterThan(first.places().getFirst().distanceKm());
            assertThat(first.places().get(1).estimatedCostVnd()).isNull();
            assertThat(first.places().getLast().distanceKm()).isNull();
            String cacheKey = redis.keys("groupsync:places:osm:hanoi:v1:*").iterator().next();
            assertThat(redis.getExpire(cacheKey)).isBetween(86_350L, 86_400L);

            assertThat(discovery.search("Ẩm thực").places()).extracting(Place::name).containsExactly("Quán ăn C");
            var empty = discovery.search("Ngoài trời");
            assertThat(empty.places()).isEmpty();
            assertThat(empty.source()).isEqualTo("OpenStreetMap");
            assertThat(discovery.search("Ngoài trời")).isEqualTo(empty);
            assertThat(calls.get()).isEqualTo(3);

            var fallback = discovery.search("Nghệ thuật");
            assertThat(discovery.search("Nghệ thuật")).isEqualTo(fallback);
            assertThat(calls.get()).isEqualTo(4);
            assertThat(fallback.source()).isEqualTo("Danh mục mẫu GROUPSYNC");
            assertThat(fallback.notice()).contains("OpenStreetMap tạm thời không khả dụng");

            var live = new PlaceDiscovery(adapter, beans.getBeanProvider(StringRedisTemplate.class), json, "osm-live", true);
            assertThat(live.itineraryPlaces()).extracting(Place::id).allMatch(id -> id.startsWith("osm-")).isNotEmpty();
            assertThat(live.itinerarySource()).isEqualTo("OpenStreetMap");
            assertThat(discovery.itinerarySource()).isEqualTo("Danh mục mẫu GROUPSYNC");
        } finally {
            connection.destroy();
            provider.stop(0);
        }
    }

    @Test
    void sanitizesMalformedProviderJsonAndInvalidCacheWithoutPersistingBadData() throws Exception {
        var provider = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        provider.createContext("/api/interpreter", exchange -> {
            try (exchange) {
                // Trả bản ghi trùng id, bản ghi tọa độ ngoài [-90, 90] và tên trắng -> adapter chỉ giữ dữ liệu sạch
                String body = """
                        {"elements":[
                          {"id":10,"type":"node","lat":21.03,"lon":105.85,"tags":{"name":"Quán hợp lệ","amenity":"cafe","charge":"50000 VND"}},
                          {"id":10,"type":"node","lat":21.03,"lon":105.85,"tags":{"name":"Trùng ID","amenity":"cafe"}},
                          {"id":11,"type":"node","lat":99.0,"lon":200.0,"tags":{"name":"Tọa độ sai","amenity":"cafe"}},
                          {"id":12,"type":"node","lat":21.03,"lon":105.85,"tags":{"name":"   ","amenity":"cafe"}}
                        ]}
                        """;
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(200, bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        provider.start();
        var connection = new LettuceConnectionFactory(new RedisStandaloneConfiguration(REDIS.getHost(), REDIS.getMappedPort(6379)));
        connection.afterPropertiesSet();
        try {
            var redis = new StringRedisTemplate(connection);
            redis.delete("groupsync:places:osm:hanoi:v1:Học tập");
            // Ghi cache bị lỗi chi phí âm -> sanitize lọc bỏ, không trả địa điểm lỗi
            redis.opsForValue().set("groupsync:places:osm:hanoi:v1:Học tập",
                    "[{\"id\":\"bad\",\"name\":\"Lỗi giá\",\"category\":\"Học tập\",\"address\":\"\",\"distanceKm\":1.0,\"estimatedCostVnd\":-500}]");
            var beans = new StaticListableBeanFactory();
            beans.addBean("redis", redis);
            var json = new ObjectMapper();
            var adapter = new OsmPlacesClient(json, URI.create("http://127.0.0.1:" + provider.getAddress().getPort() + "/api/interpreter"), 3000, true);
            var discovery = new PlaceDiscovery(adapter, beans.getBeanProvider(StringRedisTemplate.class), json, "osm", true);

            assertThat(discovery.search("Học tập").places()).isEmpty();
            redis.delete("groupsync:places:osm:hanoi:v1:Cà phê");
            var found = discovery.search("Cà phê");
            assertThat(found.places()).hasSize(2);
            assertThat(found.places().get(0).name()).isEqualTo("Quán hợp lệ");
            assertThat(found.places().get(1).name()).isEqualTo("Tọa độ sai");
            assertThat(found.places().get(1).distanceKm()).isNull();
        } finally {
            connection.destroy();
            provider.stop(0);
        }
    }
}
