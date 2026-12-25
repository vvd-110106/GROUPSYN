package com.groupsync.persistence;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.persistence.EntityManagerFactory;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

@SpringBootTest(properties = "spring.jpa.hibernate.ddl-auto=create-drop")
@ActiveProfiles("test")
class EntityMappingTest {

    @Autowired
    private EntityManagerFactory entityManagerFactory;

    @Test
    void registersAll25MvpJpaEntities() {
        // 24 entity gốc (V1–V5) + EventIdempotencyKeyEntity (V6) phục vụ chống tạo sự kiện trùng nguyên tử.
        int entityCount = entityManagerFactory.getMetamodel().getEntities().size();
        assertThat(entityCount).isEqualTo(25);
    }
}
