package com.carrental.modules.vehicle.service;

import com.carrental.exception.DomainException;
import com.carrental.modules.vehicle.repository.VehicleCatalogRepository;
import com.carrental.security.Actor;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class VehicleCatalogService {
    private final VehicleCatalogRepository repository;
    public VehicleCatalogService(VehicleCatalogRepository repository) { this.repository = repository; }
    /** RENT-5, PRICE-1, PRICE-2: {@code surcharges}, {@code discounts} and {@code dayRates} belong to a vehicle category; absent when it has none and for other catalogs. */
    public record Item(String id, String name, String revision,
                       @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) SurchargeRates surcharges,
                       @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) LongRentalDiscounts discounts,
                       @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) DayRates dayRates) {}
    static final String CATEGORIES = "vehicle-categories";

    public record NamedItem(String id, String name) {}
    public record PublicCatalog(List<NamedItem> brands, List<NamedItem> categories, List<NamedItem> amenities) {}
    private List<NamedItem> names(String kind) {
        return repository.list(kind).stream().map(row -> new NamedItem(row.id(), row.name())).toList();
    }
    public PublicCatalog publicCatalog() {
        return new PublicCatalog(names("vehicle-brands"), names("vehicle-categories"), names("amenities"));
    }
    private Item view(String kind, String id, String name) {
        return view(kind, id, name, CATEGORIES.equals(kind) ? repository.surcharges(id) : null, CATEGORIES.equals(kind) ? repository.discounts(id) : null, CATEGORIES.equals(kind) ? repository.dayRates(id) : null);
    }
    private Item view(String kind, String id, String name, SurchargeRates rates, LongRentalDiscounts discounts, DayRates dayRates) {
        try {
            byte[] bytes = (kind + "\0" + id + "\0" + name + (rates == null ? "" : "\0" + rates) + (discounts == null ? "" : "\0" + discounts) + (dayRates == null ? "" : "\0" + dayRates)).getBytes(StandardCharsets.UTF_8);
            return new Item(id, name, HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)), rates, discounts, dayRates);
        } catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
    private String name(String name) {
        if (name == null || name.strip().isEmpty() || name.strip().length() > 100)
            throw DomainException.bad("Tên phải có từ 1 đến 100 ký tự.");
        return name.strip();
    }
    public List<Item> list(Actor actor, String kind) {
        actor.require("ADMIN");
        var rates = CATEGORIES.equals(kind) ? repository.surcharges() : java.util.Map.<String, SurchargeRates>of();
        var discounts = CATEGORIES.equals(kind) ? repository.discounts() : java.util.Map.<String, LongRentalDiscounts>of();
        var dayRates = CATEGORIES.equals(kind) ? repository.dayRates() : java.util.Map.<String, DayRates>of();
        return repository.list(kind).stream().map(row -> view(kind, row.id(), row.name(), rates.get(row.id()), discounts.get(row.id()), dayRates.get(row.id()))).toList();
    }
    @Transactional
    public Item create(Actor actor, String kind, String input) {
        actor.require("ADMIN");
        String name = name(input), id = UUID.randomUUID().toString();
        try { repository.insert(kind, id, name); }
        catch (DuplicateKeyException e) { throw DomainException.conflict("Tên danh mục đã tồn tại."); }
        return view(kind, id, name);
    }
    @Transactional
    public Item update(Actor actor, String kind, String id, String input, String expectedRevision) {
        actor.require("ADMIN");
        String name = name(input);
        if (expectedRevision == null || !expectedRevision.matches("[a-f0-9]{64}"))
            throw DomainException.bad("expectedRevision không hợp lệ.");
        VehicleCatalogRepository.Row row = repository.lock(kind, id).orElseThrow(DomainException::missing);
        if (!view(kind, row.id(), row.name()).revision().equals(expectedRevision))
            throw DomainException.conflict("Danh mục đã thay đổi. Vui lòng tải lại.");
        try { repository.update(kind, id, name); }
        catch (DuplicateKeyException e) { throw DomainException.conflict("Tên danh mục đã tồn tại."); }
        return view(kind, id, name);
    }
    /** RENT-5: the prices apply to bookings made from now on; bookings already made keep the prices they were made with. */
    @Transactional
    public Item updateSurcharges(Actor actor, String id, java.math.BigDecimal fuelStep, java.math.BigDecimal cleaning, java.math.BigDecimal odor, String expectedRevision) {
        actor.require("ADMIN");
        var rates = SurchargeRates.of(fuelStep, cleaning, odor);
        if (expectedRevision == null || !expectedRevision.matches("[a-f0-9]{64}"))
            throw DomainException.bad("expectedRevision không hợp lệ.");
        var row = repository.lock(CATEGORIES, id).orElseThrow(DomainException::missing);
        if (!view(CATEGORIES, row.id(), row.name()).revision().equals(expectedRevision))
            throw DomainException.conflict("Danh mục đã thay đổi. Vui lòng tải lại.");
        repository.updateSurcharges(id, rates);
        return view(CATEGORIES, row.id(), row.name());
    }
    /** PRICE-1: for bookings made from now on; bookings already made keep the list they were made with. */
    @Transactional
    public Item updateDiscounts(Actor actor, String id, java.math.BigDecimal days7, java.math.BigDecimal days14, java.math.BigDecimal days30, String expectedRevision) {
        actor.require("ADMIN");
        var list = LongRentalDiscounts.of(days7, days14, days30);
        if (expectedRevision == null || !expectedRevision.matches("[a-f0-9]{64}"))
            throw DomainException.bad("expectedRevision không hợp lệ.");
        var row = repository.lock(CATEGORIES, id).orElseThrow(DomainException::missing);
        if (!view(CATEGORIES, row.id(), row.name()).revision().equals(expectedRevision))
            throw DomainException.conflict("Danh mục đã thay đổi. Vui lòng tải lại.");
        repository.updateDiscounts(id, list);
        return view(CATEGORIES, row.id(), row.name());
    }
    /** PRICE-2: for bookings made from now on; bookings already made keep the percents they were made with. */
    @Transactional
    public Item updateDayRates(Actor actor, String id, java.math.BigDecimal weekend, java.math.BigDecimal holiday, String expectedRevision) {
        actor.require("ADMIN");
        var rates = DayRates.of(weekend, holiday);
        if (expectedRevision == null || !expectedRevision.matches("[a-f0-9]{64}"))
            throw DomainException.bad("expectedRevision không hợp lệ.");
        var row = repository.lock(CATEGORIES, id).orElseThrow(DomainException::missing);
        if (!view(CATEGORIES, row.id(), row.name()).revision().equals(expectedRevision))
            throw DomainException.conflict("Danh mục đã thay đổi. Vui lòng tải lại.");
        repository.updateDayRates(id, rates);
        return view(CATEGORIES, row.id(), row.name());
    }
    public DayRates dayRates(String categoryId) { return repository.dayRates(categoryId); }
    public java.util.Map<String, DayRates> dayRates() { return repository.dayRates(); }
    public LongRentalDiscounts discounts(String categoryId) { return repository.discounts(categoryId); }
    public java.util.Map<String, LongRentalDiscounts> discounts() { return repository.discounts(); }
    public SurchargeRates surcharges(String categoryId) { return repository.surcharges(categoryId); }
    @Transactional
    public void delete(Actor actor, String kind, String id, String expectedRevision) {
        actor.require("ADMIN");
        if (expectedRevision == null || !expectedRevision.matches("[a-f0-9]{64}"))
            throw DomainException.bad("Cần phiên bản danh mục hợp lệ để xóa.");
        var row = repository.lock(kind, id).orElseThrow(DomainException::missing);
        if (!view(kind, row.id(), row.name()).revision().equals(expectedRevision))
            throw DomainException.conflict("Danh mục đã thay đổi. Vui lòng tải lại trước khi xóa.");
        long usage = repository.usage(kind, id);
        if (usage > 0) throw DomainException.conflict("Danh mục đang được " + usage + " xe sử dụng nên không thể xóa. Hãy chỉnh lại liên kết của xe trước.");
        try { repository.delete(kind, id); }
        catch (DataIntegrityViolationException failure) {
            throw DomainException.conflict("Danh mục đang được dữ liệu khác sử dụng nên không thể xóa. Vui lòng tải lại.");
        }
    }
}
