package com.carrental.modules.vehicle.service;
import com.carrental.modules.vehicle.entity.Vehicle;
import com.carrental.modules.vehicle.repository.VehicleRepository;
import com.carrental.modules.vehicle.repository.VehicleAmenityRepository;
import com.carrental.modules.vehicle.repository.VehicleImageRepository;
import com.carrental.modules.branch.service.BranchService;
import com.carrental.exception.DomainException;
import com.carrental.security.Actor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.*;
import java.util.Locale;
import java.time.Clock;
import java.time.Instant;
import org.springframework.data.domain.Sort;
import org.springframework.dao.DataIntegrityViolationException;
@Service public class VehicleService {
 private final VehicleRepository repo; private final BranchService branches; private final VehicleCatalogService catalogService; private final VehicleAmenityService amenityService; private final VehicleImageService imageService;
 private final Clock clock;
 private final com.fasterxml.jackson.databind.ObjectMapper json;
 private final VehicleAmenityRepository amenityLinks;
 private final VehicleImageRepository imageLinks;
 public VehicleService(VehicleRepository r, BranchService b, VehicleCatalogService catalogService, VehicleAmenityService amenityService, VehicleImageService imageService, Clock clock, VehicleAmenityRepository amenityLinks, VehicleImageRepository imageLinks, com.fasterxml.jackson.databind.ObjectMapper json) {
     repo = r; branches = b; this.catalogService = catalogService; this.amenityService = amenityService; this.imageService = imageService;
     this.clock = clock; this.amenityLinks = amenityLinks; this.imageLinks = imageLinks; this.json = json;
 }
 public record View(String id, String name, String plate, String brandId, String categoryId, String homeBranchId, String currentBranchId, int seats, String transmission, long dailyPrice, String status, String description, long version, List<VehicleAmenityService.AmenityView> amenities, List<VehicleImageService.ImageView> images, Instant createdAt) {}
 public View view(Vehicle v) {
     List<VehicleAmenityService.AmenityView> amenities = amenityService.getAmenities(v.id).amenities();
     List<VehicleImageService.ImageView> images = imageService.getImages(v.id).images();
     return new View(v.id, v.name, v.plate, v.brandId, v.categoryId, v.homeBranchId, v.currentBranchId, v.seats, v.transmission, v.dailyPrice, v.status, v.description, v.version, amenities, images, v.createdAt);
 }
 public List<View> list() {
     List<Vehicle> vehicles = repo.findAll(Sort.by(Sort.Direction.DESC, "createdAt", "id"));
     List<String> vehicleIds = vehicles.stream().map(v -> v.id).toList();
     Map<String, List<VehicleAmenityService.AmenityView>> amenityMap = vehicleIds.isEmpty() ? Map.of() : amenityService.getAmenitiesBulk(vehicleIds);
     Map<String, List<VehicleImageService.ImageView>> imageMap = vehicleIds.isEmpty() ? Map.of() : imageService.getImagesBulk(vehicleIds);
     return vehicles.stream().map(v -> {
         List<VehicleAmenityService.AmenityView> amenities = amenityMap.getOrDefault(v.id, List.of());
         List<VehicleImageService.ImageView> images = imageMap.getOrDefault(v.id, List.of());
         return new View(v.id, v.name, v.plate, v.brandId, v.categoryId, v.homeBranchId, v.currentBranchId, v.seats, v.transmission, v.dailyPrice, v.status, v.description, v.version, amenities, images, v.createdAt);
     }).toList();
 }
 public Vehicle get(String id) { return repo.findById(id).orElseThrow(DomainException::missing); }
 public Vehicle lock(String id) { return repo.lock(id).orElseThrow(DomainException::missing); }
 /** NV3: current condition photo set (JSON or null); 404 for an unknown vehicle. */
 public String conditionPhotos(String id) { return repo.findById(id).orElseThrow(DomainException::missing).conditionPhotos; }
 /** NV3: replace the current condition photo set; the caller holds the vehicle lock in its transaction. */
 @org.springframework.transaction.annotation.Transactional(propagation = org.springframework.transaction.annotation.Propagation.MANDATORY)
 public void publishConditionPhotos(String id, String json) { lock(id).conditionPhotos = json; }
 public VehicleCatalogService.PublicCatalog catalog() { return catalogService.publicCatalog(); }
 @Transactional public View create(Actor a, View input) {
     a.require("ADMIN"); branches.active(input.homeBranchId());
     Vehicle v = new Vehicle(); apply(v, input); v.createdAt = clock.instant().truncatedTo(java.time.temporal.ChronoUnit.MICROS); v.homeBranchId = input.homeBranchId(); v.currentBranchId = input.homeBranchId(); return persist(v);
 }
 @Transactional public View edit(Actor a, String id, View input) {
     a.require("ADMIN"); Vehicle v = lock(id); if (v.version != input.version()) throw DomainException.conflict("Xe đã thay đổi.");
     if (!spec(v).equals(spec(input))) throw DomainException.bad("Biển số, hãng, loại, số chỗ và hộp số đã khóa. Dùng Đính chính thông số và ghi lý do.");
     apply(v, input); return persist(v);
 }
 @Transactional public void delete(Actor actor, String id, long version) {
     actor.require("ADMIN");
     if (version < 0) throw DomainException.bad("Phiên bản xe không hợp lệ.");
     Vehicle vehicle = lock(id);
     if (vehicle.version != version) throw DomainException.conflict("Xe đã thay đổi. Vui lòng tải lại trước khi xóa.");
     try {
         amenityLinks.deleteByVehicleId(id);
         imageLinks.deleteByVehicleId(id);
         repo.delete(vehicle);
         repo.flush();
     } catch (DataIntegrityViolationException exception) {
         // FK RESTRICT preserves booking history; the transaction also restores image/amenity links.
         throw DomainException.conflict("Xe đã có đơn thuê hoặc dữ liệu liên quan nên không thể xóa. Hãy chuyển sang Ngừng khai thác.");
     }
 }
 public record Spec(String plate, String brandId, String categoryId, Integer seats, String transmission) {}
 public record CorrectionInput(String plate, String brandId, String categoryId,
     @com.fasterxml.jackson.databind.annotation.JsonDeserialize(using = WholeSeats.class) Integer seats,
     String transmission, String reason,
     @com.fasterxml.jackson.databind.annotation.JsonDeserialize(using = WholeVersion.class) Long expectedVersion) {}
 public static class WholeSeats extends com.fasterxml.jackson.databind.JsonDeserializer<Integer> {
     @Override public Integer deserialize(com.fasterxml.jackson.core.JsonParser parser, com.fasterxml.jackson.databind.DeserializationContext context) throws java.io.IOException {
         if (!parser.hasToken(com.fasterxml.jackson.core.JsonToken.VALUE_NUMBER_INT)) return context.reportInputMismatch(Integer.class, "Số chỗ phải là số nguyên.");
         return parser.getIntValue();
     }
 }
 public static class WholeVersion extends com.fasterxml.jackson.databind.JsonDeserializer<Long> {
     @Override public Long deserialize(com.fasterxml.jackson.core.JsonParser parser, com.fasterxml.jackson.databind.DeserializationContext context) throws java.io.IOException {
         if (!parser.hasToken(com.fasterxml.jackson.core.JsonToken.VALUE_NUMBER_INT)) return context.reportInputMismatch(Long.class, "Phiên bản phải là số nguyên.");
         return parser.getLongValue();
     }
 }
 public record SpecCorrection(Instant at, String actorId, String actorName, String reason, Spec before, Spec after) {}
 private String normalizePlate(String plate) { return plate == null ? null : plate.strip().toUpperCase(Locale.ROOT); }
 private Spec spec(Vehicle v) { return new Spec(normalizePlate(v.plate), v.brandId, v.categoryId, v.seats, v.transmission); }
 private Spec spec(View v) { return new Spec(normalizePlate(v.plate()), v.brandId(), v.categoryId(), v.seats(), v.transmission()); }
 private void validateSpec(Spec spec) {
     if (spec.plate() == null || spec.plate().isBlank() || spec.plate().length() > 20 || spec.brandId() == null || spec.categoryId() == null || spec.seats() == null || spec.seats() < 2 || spec.seats() > 9 || spec.transmission() == null || !Set.of("AUTO", "MANUAL").contains(spec.transmission())) throw DomainException.bad("Thông số xe không hợp lệ.");
     var catalog = catalogService.publicCatalog();
     if (catalog.brands().stream().noneMatch(item -> item.id().equals(spec.brandId())) || catalog.categories().stream().noneMatch(item -> item.id().equals(spec.categoryId()))) throw DomainException.bad("Hãng hoặc loại xe không hợp lệ.");
 }
 private void applySpec(Vehicle v, Spec spec) {
     v.plate = spec.plate(); v.brandId = spec.brandId(); v.categoryId = spec.categoryId(); v.seats = spec.seats(); v.transmission = spec.transmission();
 }
 private View persist(Vehicle v) {
     try {
         if (repo.existsByPlateIgnoreCaseAndIdNot(v.plate, v.id)) throw DomainException.conflict("Biển số xe đã tồn tại.");
         return view(repo.saveAndFlush(v));
     }
     catch (DataIntegrityViolationException failure) {
         // Also translate a competing insert/update that passed the precheck.
         for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
             if (cause instanceof java.sql.SQLException sql && (sql.getErrorCode() == 1062 || "23505".equals(sql.getSQLState()))) throw DomainException.conflict("Biển số xe đã tồn tại.");
         }
         throw failure;
     }
 }
 private List<SpecCorrection> history(Vehicle v) {
     if (v.specHistory == null) return new ArrayList<>();
     try { return json.readValue(v.specHistory, new com.fasterxml.jackson.core.type.TypeReference<ArrayList<SpecCorrection>>() {}); }
     catch (com.fasterxml.jackson.core.JsonProcessingException failure) { throw new IllegalStateException("Lịch sử thông số xe không đọc được.", failure); }
 }
 /** NV6: one recorded move of a car to another branch. */
 public record Transfer(Instant at, String actorId, String actorName, String reason, String fromBranchId, String toBranchId) {}
 public record TransferInput(String toBranchId, String reason, Long expectedVersion) {}
 private List<Transfer> transfers(Vehicle v) {
     if (v.transferHistory == null) return new ArrayList<>();
     try { return json.readValue(v.transferHistory, new com.fasterxml.jackson.core.type.TypeReference<ArrayList<Transfer>>() {}); }
     catch (com.fasterxml.jackson.core.JsonProcessingException failure) { throw new IllegalStateException("Lịch sử điều chuyển xe không đọc được.", failure); }
 }
 @Transactional(readOnly = true) public List<Transfer> transfers(Actor actor, String id) {
     actor.require("ADMIN"); var history = transfers(get(id)); Collections.reverse(history); return List.copyOf(history);
 }
 /** NV6: the operation module checked the schedule and locked the target branch; the car arrived there. */
 @Transactional(propagation = org.springframework.transaction.annotation.Propagation.MANDATORY)
 public View applyTransfer(Actor actor, String id, TransferInput input) {
     actor.require("ADMIN"); Vehicle v = lock(id);
     if (input.expectedVersion() == null || input.expectedVersion() < 0) throw DomainException.bad("Cần phiên bản xe hợp lệ.");
     if (v.version != input.expectedVersion()) throw DomainException.conflict("Xe đã thay đổi.");
     if (input.reason() == null || input.reason().isBlank() || input.reason().length() > 500) throw DomainException.bad("Lý do điều chuyển phải có từ 1 đến 500 ký tự.");
     if (input.toBranchId().equals(v.currentBranchId)) throw DomainException.bad("Xe đang ở chi nhánh này.");
     var history = transfers(v); history.add(new Transfer(clock.instant(), actor.id(), actor.fullName(), input.reason().strip(), v.currentBranchId, input.toBranchId()));
     try { v.transferHistory = json.writeValueAsString(history); }
     catch (com.fasterxml.jackson.core.JsonProcessingException failure) { throw new IllegalStateException(failure); }
     v.currentBranchId = input.toBranchId(); return view(repo.saveAndFlush(v));
 }
 @Transactional(readOnly = true) public List<SpecCorrection> corrections(Actor actor, String id) {
     actor.require("ADMIN"); var history = history(get(id)); Collections.reverse(history); return List.copyOf(history);
 }
 @Transactional(propagation = org.springframework.transaction.annotation.Propagation.MANDATORY)
 public View applyCorrection(Actor actor, String id, CorrectionInput input) {
     actor.require("ADMIN"); Vehicle v = lock(id);
     if (input.expectedVersion() == null || input.expectedVersion() < 0) throw DomainException.bad("Cần phiên bản xe hợp lệ.");
     if (v.version != input.expectedVersion()) throw DomainException.conflict("Xe đã thay đổi.");
     if (input.reason() == null || input.reason().isBlank() || input.reason().length() > 500) throw DomainException.bad("Lý do đính chính phải có từ 1 đến 500 ký tự.");
     Spec after = new Spec(normalizePlate(input.plate()), input.brandId(), input.categoryId(), input.seats(), input.transmission());
     validateSpec(after); Spec before = spec(v);
     if (before.equals(after)) throw DomainException.bad("Thông số xe không có thay đổi.");
     var history = history(v); history.add(new SpecCorrection(clock.instant(), actor.id(), actor.fullName(), input.reason().strip(), before, after));
     try { v.specHistory = json.writeValueAsString(history); }
     catch (com.fasterxml.jackson.core.JsonProcessingException failure) { throw new IllegalStateException(failure); }
     applySpec(v, after); return persist(v);
 }
 private void apply(Vehicle v, View i) {
     Spec spec = spec(i); validateSpec(spec);
     if (i.name() == null || i.name().isBlank() || i.name().length() > 120 || i.dailyPrice() < 1 || i.dailyPrice() > 100000000 || i.status() == null || !Set.of("ACTIVE", "MAINTENANCE", "INACTIVE").contains(i.status())) throw DomainException.bad("Thông số xe không hợp lệ.");
     applySpec(v, spec); v.name = i.name().strip(); v.dailyPrice = i.dailyPrice(); v.status = i.status(); v.description = i.description();
 }
 @Transactional public View operation(Actor actor, String id, String status, long version) {
     if (status == null || !Set.of("ACTIVE", "MAINTENANCE").contains(status)) throw DomainException.bad("Staff chỉ cập nhật trạng thái vận hành.");
     Vehicle v = lock(id); branches.requireStaff(actor, v.currentBranchId);
     if (v.version != version) throw DomainException.conflict("Xe đã thay đổi.");
     if ("INACTIVE".equals(v.status) || !Set.of("ACTIVE", "MAINTENANCE").contains(status)) throw DomainException.bad("Staff chỉ cập nhật trạng thái vận hành.");
     v.status = status; repo.flush(); return view(v);
 }
}
