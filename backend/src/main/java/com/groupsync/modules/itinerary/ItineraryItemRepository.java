package com.groupsync.modules.itinerary;

import com.groupsync.modules.itinerary.entity.ItineraryItemEntity;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

interface ItineraryItemRepository extends JpaRepository<ItineraryItemEntity, Long> {
    List<ItineraryItemEntity> findByItineraryIdInOrderBySortOrderAscIdAsc(Collection<Long> itineraryIds);
}
