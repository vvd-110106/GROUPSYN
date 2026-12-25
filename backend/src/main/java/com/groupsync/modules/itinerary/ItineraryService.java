package com.groupsync.modules.itinerary;

import com.groupsync.modules.budget.BudgetPlanRepository;
import com.groupsync.modules.budget.entity.BudgetPlanEntity;
import com.groupsync.exception.AppException;
import com.groupsync.exception.ErrorCode;
import com.groupsync.modules.group.entity.GroupEntity;
import com.groupsync.modules.group.entity.GroupMemberEntity;
import com.groupsync.modules.group.repository.GroupMemberRepository;
import com.groupsync.modules.itinerary.ItineraryData.Activity;
import com.groupsync.modules.itinerary.ItineraryData.Create;
import com.groupsync.modules.itinerary.ItineraryData.Generate;
import com.groupsync.modules.itinerary.ItineraryData.Item;
import com.groupsync.modules.itinerary.ItineraryData.Plan;
import com.groupsync.modules.itinerary.ItineraryData.Update;
import com.groupsync.modules.itinerary.entity.ItineraryEntity;
import com.groupsync.modules.itinerary.entity.ItineraryEntity.Status;
import com.groupsync.modules.itinerary.entity.ItineraryItemEntity;
import com.groupsync.modules.user.repository.UserRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class ItineraryService {
    private final ItineraryRepository plans;
    private final ItineraryItemRepository items;
    private final GroupMemberRepository members;
    private final UserRepository users;
    private final BudgetPlanRepository budgets;
    private final Clock clock;

    ItineraryService(ItineraryRepository plans, ItineraryItemRepository items, GroupMemberRepository members,
                     UserRepository users, BudgetPlanRepository budgets, Clock clock) {
        this.plans = plans;
        this.items = items;
        this.members = members;
        this.users = users;
        this.budgets = budgets;
        this.clock = clock;
    }

    List<Plan> list(Long userId) {
        List<ItineraryEntity> found = plans.findAccessible(userId);
        if (found.isEmpty()) return List.of();
        var grouped = items.findByItineraryIdInOrderBySortOrderAscIdAsc(found.stream().map(ItineraryEntity::getId).toList())
                .stream().collect(Collectors.groupingBy(item -> item.getItinerary().getId()));
        return found.stream().map(plan -> view(plan, grouped.getOrDefault(plan.getId(), List.of()), canConfirm(userId, plan))).toList();
    }

    Plan detail(Long userId, Long id) {
        ItineraryEntity plan = requireAccessible(userId, id);
        return view(plan, loadItems(id), canConfirm(userId, plan));
    }

    void checkGroup(Long userId, Long groupId) {
        if (groupId != null) membership(userId, groupId);
    }

    @Transactional
    Plan create(Long userId, Create request) {
        var activities = request.items() == null ? List.<Activity>of() : request.items();
        return save(userId, request.groupId(), request.title(), request.destination(), request.planDate(), activities, null);
    }

    @Transactional
    Plan saveGenerated(Long userId, Generate request, List<Activity> activities) {
        Plan saved = save(userId, request.groupId(), request.title(), request.destination(), request.planDate(),
                activities, ItineraryGenerator.PROMPT_VERSION);
        if (request.budgetLimit() != null || request.participantCount() != null) {
            var budget = new BudgetPlanEntity();
            budget.setItinerary(plans.getReferenceById(saved.id()));
            if (request.budgetLimit() != null) budget.setBudgetLimit(request.budgetLimit());
            if (request.participantCount() != null) budget.setParticipantCount(request.participantCount().shortValue());
            budgets.save(budget);
        }
        return saved;
    }

    private Plan save(Long userId, Long groupId, String title, String destination, LocalDate date,
                      List<Activity> activities, String promptVersion) {
        TimelineRules.validateNotPastDate(date, clock);
        TimelineRules.validate(date, activities);
        TimelineRules.validateAllFuture(activities, clock.instant());
        var plan = new ItineraryEntity();
        if (groupId != null) plan.setGroup(membership(userId, groupId).getGroup());
        plan.setOwner(users.getReferenceById(userId));
        plan.setTitle(title.strip());
        plan.setDestination(clean(destination));
        plan.setPlanDate(date);
        plan.setAiGenerated(promptVersion != null);
        plan.setPromptVersion(promptVersion);
        plans.save(plan);
        var saved = new ArrayList<ItineraryItemEntity>();
        for (Activity activity : activities) saved.add(newItem(plan, (short) saved.size(), activity));
        return view(plan, items.saveAll(saved), true);
    }

    @Transactional
    Plan update(Long userId, Long id, Update request) {
        ItineraryEntity plan = lockedPlan(userId, id);
        List<ItineraryItemEntity> current = loadItems(id);
        boolean editingMetadata = request.title() != null || request.destination() != null;
        if (editingMetadata) {
            requireEditableTimeline(plan);
        }
        if (request.title() != null) {
            if (request.title().isBlank()) throw new AppException(ErrorCode.VALIDATION_ERROR, "Vui lòng nhập tên kế hoạch.");
            plan.setTitle(request.title().strip());
        }
        if (request.destination() != null) plan.setDestination(clean(request.destination()));
        if (request.status() != null) {
            if (!canConfirm(userId, plan)) {
                throw new AppException(ErrorCode.FORBIDDEN, "Chỉ chủ kế hoạch hoặc chủ nhóm được thay đổi trạng thái.");
            }
            applyStatusTransition(plan, request.status(), current);
        }
        return view(plan, current, canConfirm(userId, plan));
    }

    private void applyStatusTransition(ItineraryEntity plan, Status targetStatus, List<ItineraryItemEntity> current) {
        Status currentStatus = plan.getStatus();
        if (targetStatus == currentStatus) return;
        Instant now = clock.instant();
        if (targetStatus == Status.CONFIRMED) {
            if (currentStatus != Status.DRAFT) {
                throw new AppException(ErrorCode.CONFLICT, "Không thể xác nhận trạng thái kế hoạch này.");
            }
            if (current.isEmpty()) {
                throw new AppException(ErrorCode.VALIDATION_ERROR, "Cần ít nhất một hoạt động để xác nhận.");
            }
            List<Activity> activities = current.stream().map(ItineraryService::activity).toList();
            TimelineRules.validate(plan.getPlanDate(), activities);
            LocalDate today = LocalDate.now(clock.withZone(TimelineRules.VIETNAM));
            boolean anyExpired = plan.getPlanDate().isBefore(today)
                    || current.stream().anyMatch(item -> !item.getStartTimeUtc().isAfter(now));
            if (anyExpired) {
                throw new AppException(ErrorCode.CONFLICT,
                        "Không thể xác nhận lịch trình có hoạt động đã bắt đầu hoặc đã trôi qua.");
            }
            plan.setStatus(Status.CONFIRMED);
            return;
        }
        if (targetStatus == Status.COMPLETED) {
            if (currentStatus != Status.CONFIRMED) {
                throw new AppException(ErrorCode.CONFLICT, "Chỉ có thể đánh dấu hoàn thành lịch trình đã xác nhận.");
            }
            plan.setStatus(Status.COMPLETED);
            return;
        }
        if (targetStatus == Status.CANCELLED) {
            if (currentStatus != Status.DRAFT && currentStatus != Status.CONFIRMED) {
                throw new AppException(ErrorCode.CONFLICT, "Không thể hủy lịch trình ở trạng thái hiện tại.");
            }
            plan.setStatus(Status.CANCELLED);
            return;
        }
        throw new AppException(ErrorCode.CONFLICT, "Không thể chuyển sang trạng thái kế hoạch này.");
    }

    @Transactional
    void delete(Long userId, Long id) {
        ItineraryEntity plan = lockedPlan(userId, id);
        for (ItineraryItemEntity item : loadItems(id)) items.delete(item);
        plans.delete(plan);
    }

    @Transactional
    Plan addItem(Long userId, Long id, Activity activity) {
        ItineraryEntity plan = lockedPlan(userId, id);
        requireEditableTimeline(plan);
        Instant now = clock.instant();
        if (activity.startTimeUtc() != null && !TimelineRules.millis(activity.startTimeUtc()).isAfter(now)) {
            throw new AppException(ErrorCode.VALIDATION_ERROR,
                    "Không thể thêm hoạt động có thời gian bắt đầu ở quá khứ hoặc hiện tại.");
        }
        List<ItineraryItemEntity> current = loadItems(id);
        var candidate = timeline(current);
        candidate.add(activity);
        TimelineRules.validate(plan.getPlanDate(), candidate);
        current.add(items.save(newItem(plan, (short) current.size(), activity)));
        return view(plan, current, canConfirm(userId, plan));
    }

    @Transactional
    Plan updateItem(Long userId, Long id, Long itemId, Activity patch) {
        ItineraryEntity plan = lockedPlan(userId, id);
        requireEditableTimeline(plan);
        Instant now = clock.instant();
        var current = loadItems(id);
        var item = findItem(current, itemId);
        requireUnlocked(item);
        Activity updated = merge(item, patch);
        boolean timeChanged = !TimelineRules.millis(updated.startTimeUtc()).equals(TimelineRules.millis(item.getStartTimeUtc()))
                || !TimelineRules.millis(updated.endTimeUtc()).equals(TimelineRules.millis(item.getEndTimeUtc()));
        if (timeChanged) {
            if (!item.getStartTimeUtc().isAfter(now)) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Không thể thay đổi thời gian của hoạt động đã bắt đầu hoặc đã diễn ra.");
            }
            if (!TimelineRules.millis(updated.startTimeUtc()).isAfter(now)) {
                throw new AppException(ErrorCode.VALIDATION_ERROR,
                        "Không thể dời hoạt động tương lai về thời điểm quá khứ hoặc hiện tại.");
            }
        }
        var candidate = timeline(current);
        candidate.set(current.indexOf(item), updated);
        TimelineRules.validate(plan.getPlanDate(), candidate);
        apply(item, updated);
        return view(plan, current, canConfirm(userId, plan));
    }

    @Transactional
    Plan setItemLock(Long userId, Long id, Long itemId, boolean locked) {
        ItineraryEntity plan = lockedPlan(userId, id);
        requireEditableTimeline(plan);
        List<ItineraryItemEntity> current = loadItems(id);
        findItem(current, itemId).setLocked(locked);
        return view(plan, current, canConfirm(userId, plan));
    }

    @Transactional
    Plan saveRegenerated(Long userId, Plan before, List<Activity> regenerated) {
        ItineraryEntity plan = lockedPlan(userId, before.id());
        requireEditableTimeline(plan);
        List<ItineraryItemEntity> current = loadItems(before.id());
        boolean canConfirm = canConfirm(userId, plan);
        // Kiểm tra lại dưới khóa ghi để không ghi đè thay đổi/hủy/hoàn thành trong lúc chờ AI.
        if (!before.equals(view(plan, current, canConfirm))) {
            throw new AppException(ErrorCode.CONFLICT, "Lịch trình đã thay đổi. Vui lòng tải lại và thử lại.");
        }
        Instant now = clock.instant();
        var candidate = new ArrayList<Activity>();
        int next = 0;
        for (ItineraryItemEntity item : current) {
            if (item.isLocked() || !item.getStartTimeUtc().isAfter(now)) {
                candidate.add(activity(item));
            } else {
                if (next >= regenerated.size()) {
                    throw new AppException(ErrorCode.CONFLICT, "Lịch trình đã thay đổi. Vui lòng tải lại và thử lại.");
                }
                Activity replacement = regenerated.get(next++);
                if (!TimelineRules.millis(replacement.startTimeUtc()).isAfter(now)) {
                    throw new AppException(ErrorCode.CONFLICT,
                            "Khung giờ cần tạo lại đã trôi qua trong lúc xử lý. Vui lòng tải lại và thử lại.");
                }
                candidate.add(replacement);
            }
        }
        if (next != regenerated.size()) {
            throw new AppException(ErrorCode.CONFLICT, "Lịch trình đã thay đổi. Vui lòng tải lại và thử lại.");
        }
        TimelineRules.validate(plan.getPlanDate(), candidate);
        for (int index = 0; index < current.size(); index++) {
            ItineraryItemEntity item = current.get(index);
            if (!item.isLocked() && item.getStartTimeUtc().isAfter(now)) {
                apply(item, candidate.get(index));
                item.setLatitude(null);
                item.setLongitude(null);
            }
        }
        return view(plan, current, canConfirm);
    }

    @Transactional
    Plan removeItem(Long userId, Long id, Long itemId) {
        ItineraryEntity plan = lockedPlan(userId, id);
        requireEditableTimeline(plan);
        var current = loadItems(id);
        var item = findItem(current, itemId);
        requireUnlocked(item);
        if (plan.getStatus() == Status.CONFIRMED && current.size() == 1) {
            throw new AppException(ErrorCode.CONFLICT, "Kế hoạch đã xác nhận phải còn ít nhất một hoạt động.");
        }
        current.remove(item);
        items.delete(item);
        setOrder(current);
        return view(plan, current, canConfirm(userId, plan));
    }

    @Transactional
    Plan reorder(Long userId, Long id, List<Long> itemIds) {
        ItineraryEntity plan = lockedPlan(userId, id);
        requireEditableTimeline(plan);
        Map<Long, ItineraryItemEntity> current = loadItems(id).stream()
                .collect(Collectors.toMap(ItineraryItemEntity::getId, Function.identity()));
        if (itemIds.size() != current.size() || !new HashSet<>(itemIds).equals(current.keySet())) {
            throw new AppException(ErrorCode.VALIDATION_ERROR, "Danh sách sắp xếp phải chứa đúng các hoạt động của kế hoạch.");
        }
        var ordered = itemIds.stream().map(current::get).toList();
        setOrder(ordered);
        return view(plan, ordered, canConfirm(userId, plan));
    }

    private static void requireEditableTimeline(ItineraryEntity plan) {
        if (plan.getStatus() == Status.COMPLETED || plan.getStatus() == Status.CANCELLED) {
            throw new AppException(ErrorCode.CONFLICT,
                    "Kế hoạch đã hoàn thành hoặc đã hủy nên không thể chỉnh sửa lịch trình.");
        }
    }

    @Transactional
    public ItineraryEntity lockedPlan(Long userId, Long id) {
        // Khóa kế hoạch trước khi đọc danh sách để hai lượt sửa không thể cùng lưu giờ trùng.
        ItineraryEntity plan = plans.findForUpdate(id).orElseThrow(ItineraryService::notFound);
        requireAccess(userId, plan);
        return plan;
    }

    public ItineraryEntity requireAccessible(Long userId, Long id) {
        ItineraryEntity plan = plans.findById(id).orElseThrow(ItineraryService::notFound);
        requireAccess(userId, plan);
        return plan;
    }

    private void requireAccess(Long userId, ItineraryEntity plan) {
        if (plan.getGroup() != null) membership(userId, plan.getGroup().getId());
        else if (!userId.equals(plan.getOwner().getId())) throw new AppException(ErrorCode.FORBIDDEN);
    }

    private GroupMemberEntity membership(Long userId, Long groupId) {
        var member = members.findByGroupIdAndUserId(groupId, userId).orElseThrow(() -> new AppException(ErrorCode.FORBIDDEN));
        if (member.getGroup().getStatus() != GroupEntity.Status.ACTIVE || member.getGroup().getDeletedAt() != null) {
            throw new AppException(ErrorCode.FORBIDDEN);
        }
        return member;
    }

    private boolean canConfirm(Long userId, ItineraryEntity plan) {
        return userId.equals(plan.getOwner().getId()) || plan.getGroup() != null && userId.equals(plan.getGroup().getOwner().getId());
    }

    private List<ItineraryItemEntity> loadItems(Long id) {
        return new ArrayList<>(items.findByItineraryIdInOrderBySortOrderAscIdAsc(List.of(id)));
    }

    private static ItineraryItemEntity findItem(List<ItineraryItemEntity> current, Long id) {
        return current.stream().filter(item -> id.equals(item.getId())).findFirst().orElseThrow(ItineraryService::notFound);
    }

    private static void requireUnlocked(ItineraryItemEntity item) {
        if (item.isLocked()) throw new AppException(ErrorCode.CONFLICT, "Hoạt động đã khóa, không thể thay đổi.");
    }

    private static void setOrder(List<ItineraryItemEntity> ordered) {
        for (short i = 0; i < ordered.size(); i++) ordered.get(i).setSortOrder(i);
    }

    private static ArrayList<Activity> timeline(List<ItineraryItemEntity> current) {
        return current.stream().map(ItineraryService::activity).collect(Collectors.toCollection(ArrayList::new));
    }

    private static Activity activity(ItineraryItemEntity item) {
        return new Activity(item.getTitle(), item.getPlaceName(), item.getAddress(), item.getStartTimeUtc(), item.getEndTimeUtc(),
                item.getEstimatedCost(), item.isCostIsEstimated(), item.getDataSource(), item.getNotes());
    }

    private static Activity merge(ItineraryItemEntity item, Activity patch) {
        return new Activity(Objects.requireNonNullElse(patch.title(), item.getTitle()),
                patch.placeName() == null ? item.getPlaceName() : patch.placeName(),
                patch.address() == null ? item.getAddress() : patch.address(),
                Objects.requireNonNullElse(patch.startTimeUtc(), item.getStartTimeUtc()),
                Objects.requireNonNullElse(patch.endTimeUtc(), item.getEndTimeUtc()),
                Objects.requireNonNullElse(patch.estimatedCost(), item.getEstimatedCost()),
                Objects.requireNonNullElse(patch.costIsEstimated(), item.isCostIsEstimated()),
                patch.dataSource() == null ? item.getDataSource() : patch.dataSource(), patch.notes() == null ? item.getNotes() : patch.notes());
    }

    private static ItineraryItemEntity newItem(ItineraryEntity plan, short order, Activity input) {
        var item = new ItineraryItemEntity();
        item.setItinerary(plan);
        item.setSortOrder(order);
        apply(item, input);
        return item;
    }

    private static void apply(ItineraryItemEntity item, Activity input) {
        item.setTitle(input.title().strip());
        item.setPlaceName(clean(input.placeName()));
        item.setAddress(clean(input.address()));
        item.setStartTimeUtc(TimelineRules.millis(input.startTimeUtc()));
        item.setEndTimeUtc(TimelineRules.millis(input.endTimeUtc()));
        item.setEstimatedCost(input.estimatedCost());
        item.setCostIsEstimated(!Boolean.FALSE.equals(input.costIsEstimated()));
        item.setDataSource(clean(input.dataSource()));
        item.setNotes(clean(input.notes()));
    }

    private static Plan view(ItineraryEntity plan, List<ItineraryItemEntity> current, boolean canConfirm) {
        var rows = current.stream().map(item -> new Item(item.getId(), item.getSortOrder(), item.getTitle(), item.getPlaceName(),
                item.getAddress(), item.getStartTimeUtc(), item.getEndTimeUtc(), item.getEstimatedCost(), item.isCostIsEstimated(),
                item.getDataSource(), item.isLocked(), item.getNotes())).toList();
        return new Plan(plan.getId(), plan.getGroup() == null ? null : plan.getGroup().getId(), plan.getTitle(), plan.getDestination(),
                plan.getPlanDate(), plan.getStatus(), plan.isAiGenerated(), plan.getPromptVersion(), canConfirm, rows);
    }

    private static String clean(String value) { return value == null || value.isBlank() ? null : value.strip(); }

    private static AppException notFound() { return new AppException(ErrorCode.NOT_FOUND, "Không tìm thấy lịch trình hoặc hoạt động."); }
}
