package com.groupsync.modules.itinerary;

import com.groupsync.modules.itinerary.entity.ItineraryEntity;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

interface ItineraryRepository extends JpaRepository<ItineraryEntity, Long> {
    @Query("""
            select i from ItineraryEntity i left join i.group g
            where (g.id is null and i.owner.id = :userId)
            or (g.status = 'ACTIVE' and g.deletedAt is null and exists
              (select m.id from GroupMemberEntity m where m.group.id = g.id and m.user.id = :userId))
            order by i.planDate desc, i.id desc
            """)
    List<ItineraryEntity> findAccessible(Long userId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select i from ItineraryEntity i where i.id = :id")
    Optional<ItineraryEntity> findForUpdate(Long id);
}
