package com.groupsync.modules.group.repository;

import com.groupsync.modules.group.entity.AvailabilitySlotEntity;
import java.time.Instant;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface AvailabilitySlotRepository extends JpaRepository<AvailabilitySlotEntity, Long> {

    @Query("""
            select slot from AvailabilitySlotEntity slot join fetch slot.user
            where slot.group.id = :groupId and slot.startTimeUtc < :end and slot.endTimeUtc > :start
            """)
    List<AvailabilitySlotEntity> findMemberSlots(Long groupId, Instant start, Instant end);

    @Modifying
    @Query("""
            delete from AvailabilitySlotEntity slot where slot.group.id = :groupId and slot.user.id = :userId
            and slot.startTimeUtc >= :start and slot.startTimeUtc < :end and slot.startTimeUtc > :now
            """)
    void deleteMemberFutureDay(Long groupId, Long userId, Instant start, Instant end, Instant now);

    @Modifying
    @Query("delete from AvailabilitySlotEntity slot where slot.group.id = :groupId and slot.user.id = :userId")
    void deleteMemberSlots(Long groupId, Long userId);
}
