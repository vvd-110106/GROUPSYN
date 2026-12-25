package com.groupsync.integration.places;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class OsmPlacesClient {
    public static final String SOURCE = "OpenStreetMap";
    public static final int RADIUS_KM = 10;
    static final double LATITUDE = 21.0287;
    static final double LONGITUDE = 105.8523;
    private static final Pattern VND = Pattern.compile("([0-9]{1,10}) VND(?:/person)?");
    private static final List<Category> CATEGORIES = List.of(
            new Category("Cà phê", "amenity", "cafe", true),
            new Category("Ẩm thực", "amenity", "restaurant|fast_food|food_court", true),
            new Category("Nghệ thuật", "tourism", "museum|gallery", true),
            new Category("Ngoài trời", "leisure", "park|garden", false),
            new Category("Giải trí", "amenity", "cinema|theatre", true),
            new Category("Học tập", "amenity", "library", true));

    private static final String OVERPASS_HOST = "overpass-api.de";
    private final ObjectMapper json;
    private final URI endpoint;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build();
    private final Duration timeout;
    private final boolean allowExternalCalls;

    public OsmPlacesClient(ObjectMapper json, URI endpoint, long timeoutMs) {
        this(json, endpoint, timeoutMs, false);
    }

    @Autowired
    public OsmPlacesClient(ObjectMapper json, @Value("${app.places.overpass-url}") URI endpoint,
                           @Value("${app.places.timeout-ms}") long timeoutMs,
                           @Value("${app.places.allow-external-calls:false}") boolean allowExternalCalls) {
        this.json = json;
        this.endpoint = validateEndpoint(endpoint);
        this.timeout = Duration.ofMillis(timeoutMs);
        this.allowExternalCalls = allowExternalCalls;
    }

    private static URI validateEndpoint(URI endpoint) {
        if (endpoint == null || endpoint.getHost() == null || endpoint.getUserInfo() != null) {
            throw new IllegalArgumentException("Cấu hình endpoint địa điểm không hợp lệ.");
        }
        String host = endpoint.getHost().toLowerCase(Locale.ROOT);
        boolean overpass = "https".equalsIgnoreCase(endpoint.getScheme()) && OVERPASS_HOST.equals(host);
        boolean local = "http".equalsIgnoreCase(endpoint.getScheme()) && Set.of("127.0.0.1", "localhost").contains(host);
        if (!overpass && !local) {
            throw new IllegalArgumentException("Chỉ cho phép Overpass miễn phí (overpass-api.de) hoặc endpoint cục bộ.");
        }
        return endpoint;
    }

    public List<Place> search(String interest) {
        // Chặn trực tiếp tại adapter khi chưa bật cờ xác nhận 0 VNĐ, không phụ thuộc lớp gọi phía trên.
        if (!allowExternalCalls) {
            throw new AppException(ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE,
                    "Nguồn địa điểm bên ngoài đang tạm khóa theo cấu hình bảo vệ chi phí.");
        }
        List<Category> categories = CATEGORIES.stream()
                .filter(category -> "Tất cả".equals(interest) || category.name().equals(interest)).toList();
        String data = URLEncoder.encode(query(categories), StandardCharsets.UTF_8);
        var request = HttpRequest.newBuilder(endpoint).timeout(timeout)
                .header("Content-Type", "application/x-www-form-urlencoded")
                .header("User-Agent", "GROUPSYNC/1.0 (Discover)")
                .POST(HttpRequest.BodyPublishers.ofString("data=" + data)).build();
        var response = http.sendAsync(request, HttpResponse.BodyHandlers.ofString());
        try {
            var reply = response.get(timeout.toMillis(), TimeUnit.MILLISECONDS);
            if (reply.statusCode() != 200) throw new Unavailable();
            return readPlaces(json.readTree(reply.body()), categories);
        } catch (InterruptedException ex) {
            response.cancel(true);
            Thread.currentThread().interrupt();
            throw new Unavailable();
        } catch (TimeoutException ex) {
            response.cancel(true);
            throw new Unavailable();
        } catch (IOException | ExecutionException ex) {
            throw new Unavailable();
        }
    }

    private static String query(List<Category> categories) {
        var query = new StringBuilder("[out:json][timeout:8];(");
        for (Category category : categories) {
            query.append(String.format(Locale.ROOT, "nwr(around:%d,%.4f,%.4f)[%s~\"^(%s)$\"][name];",
                    RADIUS_KM * 1000, LATITUDE, LONGITUDE, category.key(), category.values()));
        }
        return query.append(");out center 180;").toString();
    }

    private static List<Place> readPlaces(JsonNode root, List<Category> categories) {
        if (root == null || !root.path("elements").isArray() || root.hasNonNull("remark")) throw new Unavailable();
        Map<String, Place> places = new LinkedHashMap<>();
        for (JsonNode element : root.path("elements")) {
            JsonNode tags = element.path("tags");
            String name = tags.path("name").asText("").strip();
            String type = element.path("type").asText();
            long id = element.path("id").asLong();
            if (name.isEmpty() || id <= 0 || !Set.of("node", "way", "relation").contains(type)) continue;
            for (Category category : categories) {
                if (!tags.path(category.key()).asText().matches(category.values())) continue;
                String key = "osm-" + type + "-" + id;
                String address = (tags.path("addr:housenumber").asText("") + " " + tags.path("addr:street").asText("")).strip();
                places.putIfAbsent(key, new Place(key, name, category.name(), address, distanceTo(element),
                        cost(tags, category), category.indoor(), tags.path("opening_hours").textValue()));
                break;
            }
        }
        return List.copyOf(places.values());
    }

    private static Double distanceTo(JsonNode element) {
        JsonNode coordinates = element.has("center") ? element.path("center") : element;
        if (!coordinates.path("lat").isNumber() || !coordinates.path("lon").isNumber()) return null;
        double lat = coordinates.path("lat").asDouble();
        double lon = coordinates.path("lon").asDouble();
        if (!Double.isFinite(lat) || !Double.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
        double latDifference = Math.toRadians(lat - LATITUDE) / 2;
        double lonDifference = Math.toRadians(lon - LONGITUDE) / 2;
        double a = Math.pow(Math.sin(latDifference), 2) + Math.cos(Math.toRadians(LATITUDE))
                * Math.cos(Math.toRadians(lat)) * Math.pow(Math.sin(lonDifference), 2);
        return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
    }

    private static Long cost(JsonNode tags, Category category) {
        if (tags.hasNonNull("charge:conditional") || tags.hasNonNull("fee:conditional")) return null;
        var charge = VND.matcher(tags.path("charge").asText(""));
        if (charge.matches()) {
            long parsed = Long.parseLong(charge.group(1));
            return parsed >= 0 && parsed <= 9_007_199_254_740_991L ? parsed : null;
        }
        // Vé vào cửa miễn phí không có nghĩa là đồ ăn và thức uống miễn phí.
        if (!Set.of("Cà phê", "Ẩm thực").contains(category.name()) && "no".equals(tags.path("fee").asText())) return 0L;
        return null;
    }

    private record Category(String name, String key, String values, boolean indoor) {}

    public static final class Unavailable extends RuntimeException {}
}
