package com.groupsync.modules.itinerary;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@Testcontainers(disabledWithoutDocker = true)
class ItineraryMySqlTest extends ItineraryHttpTest {
    @Container static final MySQLContainer<?> MYSQL = new MySQLContainer<>("mysql:8.4");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", MYSQL::getJdbcUrl);
        registry.add("spring.datasource.username", MYSQL::getUsername);
        registry.add("spring.datasource.password", MYSQL::getPassword);
        registry.add("spring.datasource.driver-class-name", MYSQL::getDriverClassName);
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
        registry.add("spring.flyway.enabled", () -> true);
    }

    @Test
    void concurrentFirstExpensesShareOneBudgetAndReturnConsistentTotals() throws Exception {
        String owner = register();
        byte[] created = mvc.perform(post(API).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                        .content(THREE_ACTIVITIES)).andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        long id = json.readTree(created).at("/data/id").asLong();
        String path = API + "/" + id + "/budget";
        var start = new CyclicBarrier(2);
        Callable<Long> submit = () -> {
            start.await(10, TimeUnit.SECONDS);
            byte[] saved = mvc.perform(post(path + "/items").header("Authorization", owner)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"title\":\"Vé xe\",\"category\":\"TRANSPORT\",\"estimatedAmount\":50000}"))
                    .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
            return json.readTree(saved).at("/data/totalEstimated").asLong();
        };
        try (var workers = Executors.newFixedThreadPool(2)) {
            var first = workers.submit(submit);
            var second = workers.submit(submit);
            assertThat(java.util.List.of(first.get(30, TimeUnit.SECONDS), second.get(30, TimeUnit.SECONDS)))
                    .containsExactlyInAnyOrder(50000L, 100000L);
        }
        byte[] saved = mvc.perform(get(path).header("Authorization", owner))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        assertThat(json.readTree(saved).at("/data/totalEstimated").asLong()).isEqualTo(100000);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM budget_plans WHERE itinerary_id = ?", Long.class, id)).isEqualTo(1);
    }

    @Test
    void concurrentCancelAndAddItemSerializeCleanlyWithoutCorruptingTimelineOrBudget() throws Exception {
        String owner = register();
        byte[] created = mvc.perform(post(API).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                        .content(THREE_ACTIVITIES)).andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        long id = json.readTree(created).at("/data/id").asLong();
        String path = API + "/" + id;
        var barrier = new CyclicBarrier(2);
        try (var workers = Executors.newFixedThreadPool(2)) {
            var cancelReq = workers.submit(() -> {
                barrier.await(10, TimeUnit.SECONDS);
                return mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put(path)
                                .header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                                .content("{\"status\":\"CANCELLED\"}"))
                        .andReturn().getResponse().getStatus();
            });
            var addReq = workers.submit(() -> {
                barrier.await(10, TimeUnit.SECONDS);
                return mvc.perform(post(path + "/items").header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                                .content("{\"title\":\"Hoạt động đồng thời\",\"startTimeUtc\":\"2027-01-08T06:00:00Z\",\"endTimeUtc\":\"2027-01-08T07:00:00Z\",\"estimatedCost\":50000}"))
                        .andReturn().getResponse().getStatus();
            });
            assertThat(cancelReq.get(30, TimeUnit.SECONDS)).isEqualTo(200);
            int addStatus = addReq.get(30, TimeUnit.SECONDS);
            assertThat(addStatus).isIn(201, 409);
            int expectedItems = addStatus == 201 ? 4 : 3;
            assertThat(jdbc.queryForObject("SELECT status FROM itineraries WHERE id = ?", String.class, id))
                    .isEqualTo("CANCELLED");
            assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM itinerary_items WHERE itinerary_id = ?", Integer.class, id))
                    .isEqualTo(expectedItems);
        }
    }

    @Test
    void concurrentCancelWithBudgetWriteAndRegenerateSerializeWithoutCorruptingData() throws Exception {
        String owner = register();
        // 1. Hủy kế hoạch đồng thời với thêm khoản chi ngân sách
        byte[] created1 = mvc.perform(post(API).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                        .content(THREE_ACTIVITIES)).andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        long id1 = json.readTree(created1).at("/data/id").asLong();
        var barrier1 = new CyclicBarrier(2);
        try (var workers = Executors.newFixedThreadPool(2)) {
            var cancelReq = workers.submit(() -> {
                barrier1.await(10, TimeUnit.SECONDS);
                return mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put(API + "/" + id1)
                                .header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                                .content("{\"status\":\"CANCELLED\"}"))
                        .andReturn().getResponse().getStatus();
            });
            var budgetReq = workers.submit(() -> {
                barrier1.await(10, TimeUnit.SECONDS);
                return mvc.perform(post(API + "/" + id1 + "/budget/items").header("Authorization", owner)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"title\":\"Chi đồng thời\",\"category\":\"FOOD\",\"estimatedAmount\":80000}"))
                        .andReturn().getResponse().getStatus();
            });
            assertThat(cancelReq.get(30, TimeUnit.SECONDS)).isEqualTo(200);
            int budgetStatus = budgetReq.get(30, TimeUnit.SECONDS);
            assertThat(budgetStatus).isIn(201, 409);
            int expectedBudgetItems = budgetStatus == 201 ? 1 : 0;
            assertThat(jdbc.queryForObject("SELECT status FROM itineraries WHERE id = ?", String.class, id1))
                    .isEqualTo("CANCELLED");
            assertThat(jdbc.queryForObject(
                    "SELECT COUNT(*) FROM budget_items bi JOIN budget_plans bp ON bi.budget_plan_id = bp.id WHERE bp.itinerary_id = ?",
                    Integer.class, id1)).isEqualTo(expectedBudgetItems);
        }

        // 2. Hủy kế hoạch đồng thời với tái tạo AI
        byte[] created2 = mvc.perform(post(API).header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                        .content(THREE_ACTIVITIES)).andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray();
        long id2 = json.readTree(created2).at("/data/id").asLong();
        var barrier2 = new CyclicBarrier(2);
        try (var workers = Executors.newFixedThreadPool(2)) {
            var cancelReq = workers.submit(() -> {
                barrier2.await(10, TimeUnit.SECONDS);
                return mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put(API + "/" + id2)
                                .header("Authorization", owner).contentType(MediaType.APPLICATION_JSON)
                                .content("{\"status\":\"CANCELLED\"}"))
                        .andReturn().getResponse().getStatus();
            });
            var regenReq = workers.submit(() -> {
                barrier2.await(10, TimeUnit.SECONDS);
                return mvc.perform(post(API + "/" + id2 + "/regenerate").header("Authorization", owner))
                        .andReturn().getResponse().getStatus();
            });
            assertThat(cancelReq.get(30, TimeUnit.SECONDS)).isEqualTo(200);
            assertThat(regenReq.get(30, TimeUnit.SECONDS)).isIn(200, 409);
            assertThat(jdbc.queryForObject("SELECT status FROM itineraries WHERE id = ?", String.class, id2))
                    .isEqualTo("CANCELLED");
            assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM itinerary_items WHERE itinerary_id = ?", Integer.class, id2))
                    .isEqualTo(3);
        }
    }
}
