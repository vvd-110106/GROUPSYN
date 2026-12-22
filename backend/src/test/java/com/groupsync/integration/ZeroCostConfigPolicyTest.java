package com.groupsync.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.context.config.ConfigDataEnvironmentPostProcessor;
import org.springframework.boot.logging.DeferredLogs;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.io.DefaultResourceLoader;
import org.yaml.snakeyaml.Yaml;

class ZeroCostConfigPolicyTest {

    private static final Pattern GOOGLE_API_KEY_PATTERN = Pattern.compile("AIza[0-9A-Za-z_-]{20,}");
    private static final Pattern SECRET_PREFIX_PATTERN = Pattern.compile("\\b(sk-[A-Za-z0-9]{16,}|AQ\\.[A-Za-z0-9._-]{12,}|SG\\.[A-Za-z0-9._-]{16,})");
    private static final Pattern TRUE_DEFAULT_PLACEHOLDER = Pattern.compile("\\$\\{[^}:]+:true\\}", Pattern.CASE_INSENSITIVE);
    private static final Pattern COMPOSE_TRUE_DEFAULT = Pattern.compile("\\$\\{[^}:]+:-true\\}", Pattern.CASE_INSENSITIVE);

    @Test
    void validatesAllRepositorySpringYamlConfigsForZeroCostPolicy() throws IOException {
        Path resources = locateRepoRoot().resolve("backend/src/main/resources");
        validateBaseApplicationYaml(Files.readString(resources.resolve("application.yml"), StandardCharsets.UTF_8));
        validateDevApplicationYaml(Files.readString(resources.resolve("application-dev.yml"), StandardCharsets.UTF_8));
        validateTestApplicationYaml(Files.readString(resources.resolve("application-test.yml"), StandardCharsets.UTF_8));
        validateProdApplicationYaml(Files.readString(resources.resolve("application-prod.yml"), StandardCharsets.UTF_8));
        validateStagingApplicationYaml(Files.readString(resources.resolve("application-staging.yml"), StandardCharsets.UTF_8));
    }

    @Test
    void validatesAllExampleEnvAndDockerComposeFilesForZeroCostPolicy() throws IOException {
        Path repoRoot = locateRepoRoot();
        validateBackendEnvExample(Files.readString(repoRoot.resolve(".env.example"), StandardCharsets.UTF_8), ".env.example");
        validateStagingEnvExample(Files.readString(repoRoot.resolve(".env.staging.example"), StandardCharsets.UTF_8), ".env.staging.example");
        validateFrontendEnvExample(Files.readString(repoRoot.resolve("frontend/.env.example"), StandardCharsets.UTF_8));
        validateDockerComposeDev(Files.readString(repoRoot.resolve("docker-compose.yml"), StandardCharsets.UTF_8));
        validateDockerComposeStaging(Files.readString(repoRoot.resolve("docker-compose.staging.yml"), StandardCharsets.UTF_8));
    }

    @Test
    void verifiesTestStagingAndProdProfilesNeverImportDevDotEnvWhileDevProfileDoes(@TempDir Path tempDir) throws Exception {
        Path workDir = tempDir.resolve("nested-backend");
        Files.createDirectories(workDir);
        Files.writeString(tempDir.resolve(".env"), """
                SPRING_PROFILES_ACTIVE=dev
                AI_ALLOW_EXTERNAL_CALLS=true
                PLACES_ALLOW_EXTERNAL_CALLS=true
                MAIL_ALLOW_EXTERNAL_SMTP=true
                MAIL_APPROVED_EXTERNAL_HOSTS=smtp.gmail.com
                GEMINI_API_KEY=simulated-dotenv-secret-key
                MAIL_HOST=smtp.gmail.com
                """, StandardCharsets.UTF_8);

        // Chạy nạp cấu hình thực tế của Spring Boot ConfigData với profile test/staging/prod để bảo đảm không kích hoạt dev và không nạp .env.
        for (String profile : List.of("test", "staging", "prod")) {
            StandardEnvironment env = loadSpringEnvironment(profile);
            assertThat(env.getActiveProfiles()).containsExactly(profile);
            assertThat(hasDotEnvPropertySource(env))
                    .as("Profile " + profile + " tuyệt đối không được nạp nguồn .env của dev")
                    .isFalse();
            assertThat(env.getProperty("app.ai.allow-external-calls", Boolean.class)).isFalse();
            assertThat(env.getProperty("app.places.allow-external-calls", Boolean.class)).isFalse();
            assertThat(env.getProperty("app.mail.allow-external-smtp", Boolean.class)).isFalse();
            assertThat(env.getProperty("app.mail.approved-external-hosts", "")).isEmpty();
            assertThat(env.getProperty("app.ai.gemini-api-key", "").isEmpty())
                    .as("Profile " + profile + " không được kế thừa GEMINI_API_KEY từ .env")
                    .isTrue();
        }

        // Chạy tiến trình JVM cách ly tại thư mục tạm (có ../.env giả lập) để xác minh dev vẫn nạp .env còn staging/test không nạp.
        String devProbe = runIsolatedConfigProbe(workDir, "");
        assertThat(devProbe).contains("PROFILES=dev")
                .contains("HAS_DOTENV=true")
                .contains("GEMINI_KEY_MATCH=true");

        String testProbe = runIsolatedConfigProbe(workDir, "test");
        assertThat(testProbe).contains("PROFILES=test")
                .contains("HAS_DOTENV=false")
                .contains("AI_EXT=false")
                .contains("PLACES_EXT=false")
                .contains("MAIL_EXT=false")
                .contains("GEMINI_KEY_EMPTY=true");

        String stagingProbe = runIsolatedConfigProbe(workDir, "staging");
        assertThat(stagingProbe).contains("PROFILES=staging")
                .contains("HAS_DOTENV=false")
                .contains("AI_EXT=false")
                .contains("PLACES_EXT=false")
                .contains("MAIL_EXT=false")
                .contains("GEMINI_KEY_EMPTY=true");
    }

    @Test
    void detectsMisconfigurationsAcrossInMemoryCopiesWithoutTouchingRealFiles() throws IOException {
        Path repoRoot = locateRepoRoot();
        Path resources = repoRoot.resolve("backend/src/main/resources");
        String baseYaml = Files.readString(resources.resolve("application.yml"), StandardCharsets.UTF_8);
        String prodYaml = Files.readString(resources.resolve("application-prod.yml"), StandardCharsets.UTF_8);
        String testYaml = Files.readString(resources.resolve("application-test.yml"), StandardCharsets.UTF_8);
        String envExample = Files.readString(repoRoot.resolve(".env.example"), StandardCharsets.UTF_8);
        String frontendEnv = Files.readString(repoRoot.resolve("frontend/.env.example"), StandardCharsets.UTF_8);
        String stagingCompose = Files.readString(repoRoot.resolve("docker-compose.staging.yml"), StandardCharsets.UTF_8);

        assertThatThrownBy(() -> validateBaseApplicationYaml(
                baseYaml.replace("  profiles:", "  config:\n    import: optional:file:.env[.properties]\n  profiles:")))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining(".env");

        assertThatThrownBy(() -> validateBaseApplicationYaml(
                baseYaml.replace("${AI_ALLOW_EXTERNAL_CALLS:false}", "${AI_ALLOW_EXTERNAL_CALLS:true}")))
                .isInstanceOf(AssertionError.class);

        assertThatThrownBy(() -> validateProdApplicationYaml(
                prodYaml.replace("${PLACES_ALLOW_EXTERNAL_CALLS:false}", "${PLACES_ALLOW_EXTERNAL_CALLS:true}")))
                .isInstanceOf(AssertionError.class);

        assertThatThrownBy(() -> validateTestApplicationYaml(
                testYaml.replace("overpass-url: http://127.0.0.1:9", "overpass-url: https://overpass-api.de/api/interpreter")))
                .isInstanceOf(AssertionError.class);

        String syntheticKey = "AIza" + "SySimulatedLeakedKey12345678901234";
        assertThatThrownBy(() -> validateBackendEnvExample(
                envExample.replace("GEMINI_API_KEY=", "GEMINI_API_KEY=" + syntheticKey), ".env.example"))
                .isInstanceOf(AssertionError.class);

        assertThatThrownBy(() -> validateBackendEnvExample(
                envExample.replace("MAIL_ALLOW_EXTERNAL_SMTP=false", "MAIL_ALLOW_EXTERNAL_SMTP=true"), ".env.example"))
                .isInstanceOf(AssertionError.class);

        assertThatThrownBy(() -> validateFrontendEnvExample(
                frontendEnv + "\nVITE_GEMINI_API_KEY=should-never-exist\n"))
                .isInstanceOf(AssertionError.class);

        assertThatThrownBy(() -> validateDockerComposeStaging(
                stagingCompose.replace("${STAGING_AI_ALLOW_EXTERNAL_CALLS:-false}", "${STAGING_AI_ALLOW_EXTERNAL_CALLS:-true}")))
                .isInstanceOf(AssertionError.class);
    }

    private static void validateBaseApplicationYaml(String yamlText) {
        assertNoLeakedSecrets(yamlText, "application.yml");
        Map<String, Object> doc = parseSingleYaml(yamlText);
        assertThat(readNested(doc, "spring.config.import"))
                .as("application.yml không được tự động import .env cho mọi profile")
                .isNull();
        assertThat(readNested(doc, "spring.profiles.default")).isEqualTo("dev");
        assertThat(readNested(doc, "spring.profiles.active"))
                .as("Không dùng spring.profiles.active trong application.yml để tránh tự kích hoạt dev cùng staging/prod")
                .isNull();
        assertThat(String.valueOf(readNested(doc, "app.ai.mode"))).isEqualTo("${AI_PROVIDER_MODE:mock}");
        assertThat(String.valueOf(readNested(doc, "app.ai.allow-external-calls"))).isEqualTo("${AI_ALLOW_EXTERNAL_CALLS:false}");
        assertThat(String.valueOf(readNested(doc, "app.ai.gemini-api-key"))).isEqualTo("${GEMINI_API_KEY:}");
        assertThat(String.valueOf(readNested(doc, "app.places.mode"))).isEqualTo("${PLACES_SOURCE:catalog}");
        assertThat(String.valueOf(readNested(doc, "app.places.allow-external-calls"))).isEqualTo("${PLACES_ALLOW_EXTERNAL_CALLS:false}");
        assertThat(String.valueOf(readNested(doc, "app.mail.allow-external-smtp"))).isEqualTo("${MAIL_ALLOW_EXTERNAL_SMTP:false}");
        assertThat(String.valueOf(readNested(doc, "app.mail.approved-external-hosts"))).isEqualTo("${MAIL_APPROVED_EXTERNAL_HOSTS:}");
        assertThat(String.valueOf(readNested(doc, "spring.mail.host"))).isEqualTo("${MAIL_HOST:localhost}");
        assertThat(TRUE_DEFAULT_PLACEHOLDER.matcher(yamlText).find())
                .as("application.yml không được đặt mặc định :true cho cờ dịch vụ ngoài")
                .isFalse();
    }

    private static void validateDevApplicationYaml(String yamlText) {
        assertNoLeakedSecrets(yamlText, "application-dev.yml");
        Map<String, Object> doc = parseSingleYaml(yamlText);
        String importSpec = String.valueOf(readNested(doc, "spring.config.import"));
        assertThat(importSpec).contains("optional:file:.env[.properties]", "optional:file:../.env[.properties]");
        assertThat(readNested(doc, "app.ai.allow-external-calls")).isNull();
        assertThat(readNested(doc, "app.places.allow-external-calls")).isNull();
        assertThat(readNested(doc, "app.mail.allow-external-smtp")).isNull();
    }

    private static void validateTestApplicationYaml(String yamlText) {
        assertNoLeakedSecrets(yamlText, "application-test.yml");
        Map<String, Object> doc = parseSingleYaml(yamlText);
        assertThat(readNested(doc, "spring.config.import")).isNull();
        assertThat(readNested(doc, "app.ai.mode")).isEqualTo("mock");
        assertThat(readNested(doc, "app.ai.allow-external-calls")).isEqualTo(Boolean.FALSE);
        assertThat(readNested(doc, "app.ai.gemini-api-key")).isEqualTo("");
        assertThat(String.valueOf(readNested(doc, "app.ai.gemini-base-url"))).startsWith("http://127.0.0.1:");
        assertThat(readNested(doc, "app.places.mode")).isEqualTo("catalog");
        assertThat(readNested(doc, "app.places.allow-external-calls")).isEqualTo(Boolean.FALSE);
        assertThat(String.valueOf(readNested(doc, "app.places.overpass-url"))).startsWith("http://127.0.0.1:");
        assertThat(readNested(doc, "app.mail.allow-external-smtp")).isEqualTo(Boolean.FALSE);
        assertThat(readNested(doc, "app.mail.approved-external-hosts")).isEqualTo("");
        assertThat(readNested(doc, "spring.mail.host")).isEqualTo("localhost");
        assertThat(readNested(doc, "app.admin.email")).isEqualTo("");
        assertThat(readNested(doc, "app.admin.password")).isEqualTo("");
    }

    private static void validateProdApplicationYaml(String yamlText) {
        assertNoLeakedSecrets(yamlText, "application-prod.yml");
        Map<String, Object> doc = parseSingleYaml(yamlText);
        assertThat(readNested(doc, "spring.config.import")).isNull();
        assertThat(String.valueOf(readNested(doc, "app.ai.allow-external-calls"))).isEqualTo("${AI_ALLOW_EXTERNAL_CALLS:false}");
        assertThat(String.valueOf(readNested(doc, "app.places.allow-external-calls"))).isEqualTo("${PLACES_ALLOW_EXTERNAL_CALLS:false}");
        assertThat(String.valueOf(readNested(doc, "app.mail.allow-external-smtp"))).isEqualTo("${MAIL_ALLOW_EXTERNAL_SMTP:false}");
        assertThat(String.valueOf(readNested(doc, "app.mail.approved-external-hosts"))).isEqualTo("${MAIL_APPROVED_EXTERNAL_HOSTS:}");
        assertThat(TRUE_DEFAULT_PLACEHOLDER.matcher(yamlText).find()).isFalse();
    }

    private static void validateStagingApplicationYaml(String yamlText) {
        assertNoLeakedSecrets(yamlText, "application-staging.yml");
        List<Map<String, Object>> docs = parseMultiYaml(yamlText);
        assertThat(docs).isNotEmpty();
        for (Map<String, Object> doc : docs) {
            Object importSpec = readNested(doc, "spring.config.import");
            if (importSpec != null) {
                assertThat(String.valueOf(importSpec)).doesNotContain(".env");
            }
            assertThat(readNested(doc, "app.ai.allow-external-calls")).isNotEqualTo(Boolean.TRUE);
            assertThat(readNested(doc, "app.places.allow-external-calls")).isNotEqualTo(Boolean.TRUE);
            assertThat(readNested(doc, "app.mail.allow-external-smtp")).isNotEqualTo(Boolean.TRUE);
        }
        assertThat(TRUE_DEFAULT_PLACEHOLDER.matcher(yamlText).find()).isFalse();
    }

    private static void validateBackendEnvExample(String content, String fileName) {
        assertNoLeakedSecrets(content, fileName);
        Map<String, String> values = parseDotEnv(content);
        assertThat(values.get("AI_PROVIDER_MODE")).isEqualTo("mock");
        assertThat(values.get("AI_ALLOW_EXTERNAL_CALLS")).isEqualTo("false");
        assertThat(values.get("GEMINI_API_KEY")).isEmpty();
        assertThat(values.get("PLACES_SOURCE")).isEqualTo("catalog");
        assertThat(values.get("PLACES_ALLOW_EXTERNAL_CALLS")).isEqualTo("false");
        assertThat(values.get("MAIL_HOST")).isEqualTo("localhost");
        assertThat(values.get("MAIL_ALLOW_EXTERNAL_SMTP")).isEqualTo("false");
        assertThat(values.get("MAIL_APPROVED_EXTERNAL_HOSTS")).isEmpty();
        assertThat(values.get("MAIL_PASSWORD")).isEmpty();
        assertThat(values.get("APP_ADMIN_PASSWORD")).isEmpty();
        assertPlaceholderOnly(values.get("MYSQL_PASSWORD"), "MYSQL_PASSWORD");
        assertPlaceholderOnly(values.get("MYSQL_ROOT_PASSWORD"), "MYSQL_ROOT_PASSWORD");
        assertPlaceholderOnly(values.get("REDIS_PASSWORD"), "REDIS_PASSWORD");
        assertPlaceholderOnly(values.get("JWT_SECRET"), "JWT_SECRET");
    }

    private static void validateStagingEnvExample(String content, String fileName) {
        assertNoLeakedSecrets(content, fileName);
        Map<String, String> values = parseDotEnv(content);
        assertThat(values.get("STAGING_AI_ALLOW_EXTERNAL_CALLS")).isEqualTo("false");
        assertThat(values.get("STAGING_PLACES_ALLOW_EXTERNAL_CALLS")).isEqualTo("false");
        assertThat(values.get("STAGING_MAIL_ALLOW_EXTERNAL_SMTP")).isEqualTo("false");
        assertThat(values.get("STAGING_MAIL_APPROVED_EXTERNAL_HOSTS")).isEmpty();
        assertThat(values.get("STAGING_GEMINI_API_KEY")).isEmpty();
        assertThat(values.get("STAGING_MYSQL_ROOT_PASSWORD")).isEmpty();
        assertThat(values.get("STAGING_MYSQL_PASSWORD")).isEmpty();
        assertThat(values.get("STAGING_REDIS_PASSWORD")).isEmpty();
        assertThat(values.get("STAGING_JWT_SECRET")).isEmpty();
        assertThat(values.get("STAGING_MAIL_PASSWORD")).isEmpty();
    }

    private static void validateFrontendEnvExample(String content) {
        assertNoLeakedSecrets(content, "frontend/.env.example");
        Map<String, String> values = parseDotEnv(content);
        for (String key : values.keySet()) {
            String upper = key.toUpperCase(Locale.ROOT);
            assertThat(upper)
                    .as("Frontend .env.example tuyệt đối không được khai báo bí mật hay khóa AI/SMTP: " + key)
                    .doesNotContain("GEMINI", "SECRET", "PASSWORD", "API_KEY", "SMTP");
        }
    }

    @SuppressWarnings("unchecked")
    private static void validateDockerComposeDev(String yamlText) {
        assertNoLeakedSecrets(yamlText, "docker-compose.yml");
        Map<String, Object> doc = parseSingleYaml(yamlText);
        Map<String, Object> services = (Map<String, Object>) doc.get("services");
        assertThat(services).containsKeys("mysql", "redis", "mailpit");
        for (Map.Entry<String, Object> entry : services.entrySet()) {
            Map<String, Object> service = (Map<String, Object>) entry.getValue();
            List<String> ports = (List<String>) service.get("ports");
            if (ports != null) {
                for (String port : ports) {
                    assertThat(port).as("Cổng Docker dev chỉ được mở trên loopback 127.0.0.1").startsWith("127.0.0.1:");
                }
            }
        }
    }

    @SuppressWarnings("unchecked")
    private static void validateDockerComposeStaging(String yamlText) {
        assertNoLeakedSecrets(yamlText, "docker-compose.staging.yml");
        assertThat(COMPOSE_TRUE_DEFAULT.matcher(yamlText).find())
                .as("docker-compose.staging.yml không được đặt mặc định :-true cho cờ gọi dịch vụ ngoài")
                .isFalse();
        Map<String, Object> doc = parseSingleYaml(yamlText);
        Map<String, Object> services = (Map<String, Object>) doc.get("services");
        Map<String, Object> backend = (Map<String, Object>) services.get("backend");
        Map<String, Object> env = (Map<String, Object>) backend.get("environment");
        assertThat(String.valueOf(env.get("AI_ALLOW_EXTERNAL_CALLS"))).isEqualTo("${STAGING_AI_ALLOW_EXTERNAL_CALLS:-false}");
        assertThat(String.valueOf(env.get("PLACES_ALLOW_EXTERNAL_CALLS"))).isEqualTo("${STAGING_PLACES_ALLOW_EXTERNAL_CALLS:-false}");
        assertThat(String.valueOf(env.get("MAIL_ALLOW_EXTERNAL_SMTP"))).isEqualTo("${STAGING_MAIL_ALLOW_EXTERNAL_SMTP:-false}");
        assertThat(String.valueOf(env.get("MAIL_APPROVED_EXTERNAL_HOSTS"))).isEqualTo("${STAGING_MAIL_APPROVED_EXTERNAL_HOSTS:-}");
        Map<String, Object> web = (Map<String, Object>) services.get("web");
        List<String> webPorts = (List<String>) web.get("ports");
        assertThat(webPorts).allSatisfy(port -> assertThat(port).startsWith("127.0.0.1:"));
    }

    private static StandardEnvironment loadSpringEnvironment(String profile) {
        StandardEnvironment env = new StandardEnvironment();
        // Xóa nguồn biến môi trường hệ thống để kiểm chứng hành vi nạp file cấu hình thuần túy của Spring profile.
        env.getPropertySources().remove(StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME);
        if (profile != null && !profile.isBlank()) {
            env.setActiveProfiles(profile);
        }
        SpringApplication app = new SpringApplication(new DefaultResourceLoader());
        ConfigDataEnvironmentPostProcessor processor = new ConfigDataEnvironmentPostProcessor(
                new DeferredLogs(),
                new org.springframework.boot.DefaultBootstrapContext()
        );
        processor.postProcessEnvironment(env, app);
        return env;
    }

    private static boolean hasDotEnvPropertySource(StandardEnvironment env) {
        return env.getPropertySources().stream()
                .anyMatch(ps -> ps.getName().contains(".env"));
    }

    private static String runIsolatedConfigProbe(Path workDir, String profile) throws Exception {
        String javaBin = Path.of(System.getProperty("java.home"), "bin", "java").toString();
        String classpath = System.getProperty("java.class.path");
        ProcessBuilder pb = new ProcessBuilder(
                javaBin,
                "-cp",
                classpath,
                ZeroCostConfigPolicyTest.class.getName(),
                profile
        );
        pb.directory(workDir.toFile());
        pb.redirectErrorStream(true);
        // Xóa các biến môi trường bên ngoài trong tiến trình con để chỉ kiểm chứng file .env giả lập tại workDir.
        Map<String, String> env = pb.environment();
        for (String key : List.of(
                "SPRING_PROFILES_ACTIVE", "AI_PROVIDER_MODE", "APP_AI_MODE",
                "AI_ALLOW_EXTERNAL_CALLS", "APP_AI_ALLOW_EXTERNAL_CALLS",
                "GEMINI_API_KEY", "APP_AI_GEMINI_API_KEY",
                "PLACES_SOURCE", "APP_PLACES_MODE",
                "PLACES_ALLOW_EXTERNAL_CALLS", "APP_PLACES_ALLOW_EXTERNAL_CALLS",
                "MAIL_HOST", "SPRING_MAIL_HOST",
                "MAIL_ALLOW_EXTERNAL_SMTP", "APP_MAIL_ALLOW_EXTERNAL_SMTP",
                "MAIL_APPROVED_EXTERNAL_HOSTS", "APP_MAIL_APPROVED_EXTERNAL_HOSTS"
        )) {
            env.remove(key);
        }
        Process process = pb.start();
        String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        int code = process.waitFor();
        assertThat(code).as("Tiến trình kiểm chứng profile '" + profile + "' thất bại: " + output).isZero();
        return output;
    }

    public static void main(String[] args) {
        String profile = args.length > 0 ? args[0] : "";
        StandardEnvironment env = loadSpringEnvironment(profile);
        String[] active = env.getActiveProfiles();
        String profiles = active.length > 0 ? String.join(",", active) : String.join(",", env.getDefaultProfiles());
        String key = env.getProperty("app.ai.gemini-api-key", "");
        System.out.println("PROFILES=" + profiles);
        System.out.println("HAS_DOTENV=" + hasDotEnvPropertySource(env));
        System.out.println("AI_EXT=" + env.getProperty("app.ai.allow-external-calls", "false"));
        System.out.println("PLACES_EXT=" + env.getProperty("app.places.allow-external-calls", "false"));
        System.out.println("MAIL_EXT=" + env.getProperty("app.mail.allow-external-smtp", "false"));
        System.out.println("GEMINI_KEY_EMPTY=" + key.isEmpty());
        System.out.println("GEMINI_KEY_MATCH=" + "simulated-dotenv-secret-key".equals(key));
    }

    private static void assertNoLeakedSecrets(String content, String fileName) {
        assertThat(GOOGLE_API_KEY_PATTERN.matcher(content).find())
                .as(fileName + " không được chứa khóa Google/Gemini API")
                .isFalse();
        assertThat(SECRET_PREFIX_PATTERN.matcher(content).find())
                .as(fileName + " không được chứa chuỗi bí mật API của nhà cung cấp ngoài")
                .isFalse();
    }

    private static void assertPlaceholderOnly(String value, String key) {
        assertThat(value).as(key + " phải có giá trị giữ chỗ rõ ràng trong .env.example").isNotBlank();
        String lower = value.toLowerCase(Locale.ROOT);
        assertThat(lower.contains("change_me") || lower.contains("replace_with"))
                .as(key + " trong file mẫu chỉ được dùng chuỗi giữ chỗ, không dùng mật khẩu thật")
                .isTrue();
    }

    private static Map<String, String> parseDotEnv(String content) {
        Map<String, String> map = new LinkedHashMap<>();
        for (String line : content.split("\\R")) {
            String trimmed = line.strip();
            if (trimmed.isEmpty() || trimmed.startsWith("#")) continue;
            int idx = trimmed.indexOf('=');
            if (idx > 0) {
                map.put(trimmed.substring(0, idx).strip(), trimmed.substring(idx + 1).strip());
            }
        }
        return map;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> parseSingleYaml(String yamlText) {
        Object loaded = new Yaml().load(yamlText);
        assertThat(loaded).isInstanceOf(Map.class);
        return (Map<String, Object>) loaded;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> parseMultiYaml(String yamlText) {
        List<Map<String, Object>> docs = new ArrayList<>();
        for (Object doc : new Yaml().loadAll(yamlText)) {
            if (doc instanceof Map<?, ?> map) {
                docs.add((Map<String, Object>) map);
            }
        }
        return docs;
    }

    @SuppressWarnings("unchecked")
    private static Object readNested(Map<String, Object> root, String dottedKey) {
        Object current = root;
        for (String segment : dottedKey.split("\\.")) {
            if (!(current instanceof Map<?, ?> map)) {
                return null;
            }
            current = ((Map<String, Object>) map).get(segment);
        }
        return current;
    }

    private static Path locateRepoRoot() {
        Path dir = Path.of("").toAbsolutePath().normalize();
        while (dir != null) {
            if (Files.exists(dir.resolve("docker-compose.yml")) && Files.exists(dir.resolve("backend/pom.xml"))) {
                return dir;
            }
            dir = dir.getParent();
        }
        throw new IllegalStateException("Không tìm thấy thư mục gốc repository chứa docker-compose.yml và backend/pom.xml");
    }
}
