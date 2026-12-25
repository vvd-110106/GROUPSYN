package com.groupsync.modules.recommendation;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.integration.places.OsmPlacesClient;
import com.groupsync.integration.places.Place;
import com.groupsync.modules.budget.BudgetService;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

@Component
public class PlaceDiscovery {
    private static final String PREFIX = "groupsync:places:osm:hanoi:v1:";
    private static final String UNAVAILABLE = "unavailable";
    private static final String CATALOG_SOURCE = "Danh mục mẫu GROUPSYNC";
    private static final List<Place> CATALOG = List.of(
            new Place("place_1", "Cà phê Yên", "Cà phê", "Ba Đình, Hà Nội", 2.1, 65_000L, true, null),
            new Place("sample-cafe", "Cà phê Sân Nhỏ (mẫu)", "Cà phê", "Hà Nội", 3.0, 30_000L, true, null),
            new Place("place_2", "Bảo tàng Mỹ thuật Việt Nam", "Nghệ thuật", "Ba Đình, Hà Nội", 3.4, 40_000L, true, null),
            new Place("sample-outdoor", "Công viên Thống Nhất", "Ngoài trời", "Hai Bà Trưng, Hà Nội", 4.2, 0L, false, null),
            new Place("sample-food", "Chợ Đồng Xuân", "Ẩm thực", "Hoàn Kiếm, Hà Nội", 3.1, 70_000L, true, null),
            new Place("sample-entertainment", "Nhà hát Múa rối Thăng Long", "Giải trí", "Hoàn Kiếm, Hà Nội", 4.1, 150_000L, true, null),
            new Place("sample-learning", "Thư viện Quốc gia Việt Nam", "Học tập", "Hoàn Kiếm, Hà Nội", 4.5, null, true, null));

    private final OsmPlacesClient osm;
    private final ObjectProvider<StringRedisTemplate> redisProvider;
    private final ObjectMapper json;
    private final boolean useOsm;
    private final boolean liveOnly;
    private final boolean allowExternalCalls;
    private final ConcurrentHashMap<String, Object> categoryLocks = new ConcurrentHashMap<>();

    @Autowired
    public PlaceDiscovery(OsmPlacesClient osm, ObjectProvider<StringRedisTemplate> redisProvider, ObjectMapper json,
                          @Value("${app.places.mode}") String mode,
                          @Value("${app.places.allow-external-calls:false}") boolean allowExternalCalls) {
        if (!List.of("osm", "osm-live", "catalog").contains(mode)) throw new IllegalArgumentException("Nguồn địa điểm không hợp lệ.");
        this.osm = osm;
        this.redisProvider = redisProvider;
        this.json = json;
        this.liveOnly = "osm-live".equals(mode);
        this.useOsm = liveOnly || "osm".equals(mode);
        this.allowExternalCalls = allowExternalCalls;
    }

    Found search(String interest) {
        if (!useOsm) return catalog(null);
        // Chặn gọi Overpass bên ngoài khi chưa bật cờ xác nhận 0 VNĐ; không phụ thuộc trạng thái Redis.
        if (!allowExternalCalls) return blockedExternal();
        StringRedisTemplate redis = redisProvider.getIfAvailable();
        if (redis == null) return fallback();
        String key = PREFIX + interest;
        synchronized (categoryLocks.computeIfAbsent(interest, ignored -> new Object())) {
            try {
                String cached = redis.opsForValue().get(key);
                if (UNAVAILABLE.equals(cached)) return fallback();
                if (cached != null) {
                    List<Place> parsed = sanitizePlaces(json.readValue(cached, new TypeReference<List<Place>>() {}));
                    if (parsed != null) {
                        return new Found(parsed, OsmPlacesClient.SOURCE, null);
                    }
                    // Xóa cache lỗi cấu trúc để tránh lặp lại dữ liệu hỏng.
                    redis.delete(key);
                }
                List<Place> places;
                try {
                    places = sanitizePlaces(osm.search(interest));
                    if (places == null) {
                        redis.opsForValue().set(key, UNAVAILABLE, Duration.ofMinutes(1));
                        return fallback();
                    }
                } catch (OsmPlacesClient.Unavailable ex) {
                    redis.opsForValue().set(key, UNAVAILABLE, Duration.ofMinutes(1));
                    return fallback();
                }
                redis.opsForValue().set(key, json.writeValueAsString(places), Duration.ofHours(24));
                return new Found(places, OsmPlacesClient.SOURCE, null);
            } catch (DataAccessException | JsonProcessingException ex) {
                return fallback();
            }
        }
    }

    private Found blockedExternal() {
        if (liveOnly) {
            throw new AppException(ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE,
                    "Nguồn địa điểm bên ngoài đang tạm khóa theo cấu hình bảo vệ chi phí.");
        }
        return catalog("Nguồn địa điểm bên ngoài đang tạm khóa theo cấu hình bảo vệ chi phí. Đang dùng Danh mục mẫu GROUPSYNC.");
    }

    private Found fallback() {
        if (liveOnly) {
            throw new AppException(ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE, "Không thể tải địa điểm từ OpenStreetMap. Vui lòng thử lại sau.");
        }
        return catalog("Nguồn OpenStreetMap tạm thời không khả dụng. Đang dùng Danh mục mẫu GROUPSYNC.");
    }

    private static List<Place> sanitizePlaces(List<Place> raw) {
        if (raw == null) return null;
        Map<String, Place> clean = new LinkedHashMap<>();
        for (Place p : raw) {
            if (p == null || p.id() == null || p.id().isBlank() || p.name() == null || p.name().isBlank()
                    || p.category() == null || p.category().isBlank()) {
                continue;
            }
            if (p.distanceKm() != null && (!Double.isFinite(p.distanceKm()) || p.distanceKm() < 0)) {
                continue;
            }
            if (p.estimatedCostVnd() != null && (p.estimatedCostVnd() < 0 || p.estimatedCostVnd() > BudgetService.MAX_VND)) {
                continue;
            }
            clean.putIfAbsent(p.id().strip(), new Place(
                    p.id().strip(), p.name().strip(), p.category().strip(),
                    p.address() == null ? "" : p.address().strip(),
                    p.distanceKm(), p.estimatedCostVnd(), p.indoor(), p.openHours()));
        }
        return List.copyOf(clean.values());
    }

    private static Found catalog(String notice) {
        return new Found(CATALOG, CATALOG_SOURCE, notice);
    }

    public List<Place> itineraryPlaces() {
        return liveOnly ? search("Tất cả").places() : CATALOG;
    }

    public String itinerarySource() {
        return liveOnly ? OsmPlacesClient.SOURCE : CATALOG_SOURCE;
    }

    record Found(List<Place> places, String source, String notice) {}
}
