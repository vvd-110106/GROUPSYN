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
}
