package com.carrental.modules.vehicle.repository;

import com.carrental.exception.DomainException;
import com.carrental.modules.vehicle.service.DayRates;
import com.carrental.modules.vehicle.service.LongRentalDiscounts;
import com.carrental.modules.vehicle.service.SurchargeRates;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class VehicleCatalogRepository {
    public record Row(String id, String name) {}
    private final JdbcTemplate jdbc;
    public VehicleCatalogRepository(JdbcTemplate jdbc) { this.jdbc = jdbc; }
    private String table(String kind) {
        return switch (kind) {
            case "vehicle-brands" -> "vehicle_brands";
            case "vehicle-categories" -> "vehicle_categories";
            case "amenities" -> "amenities";
            default -> throw DomainException.bad("Danh mục không hợp lệ.");
        };
    }
    public List<Row> list(String kind) {
        return jdbc.query("select id,name from " + table(kind) + " order by name,id",
            (rs, index) -> new Row(rs.getString("id"), rs.getString("name")));
    }
    public Optional<Row> lock(String kind, String id) {
        return jdbc.query("select id,name from " + table(kind) + " where id=? for update",
            (rs, index) -> new Row(rs.getString("id"), rs.getString("name")), id).stream().findFirst();
    }
    private static final String PRICES = "select id,fee_fuel_step,fee_cleaning,fee_odor from vehicle_categories";
    /** RENT-5: price lists by category id; categories without any price are left out. */
    public java.util.Map<String, SurchargeRates> surcharges() {
        var result = new java.util.HashMap<String, SurchargeRates>();
        jdbc.query(PRICES, rs -> { var rates = rates(rs); if (rates != null) result.put(rs.getString("id"), rates); });
        return result;
    }
    public SurchargeRates surcharges(String categoryId) {
        var found = jdbc.query(PRICES + " where id=?", (rs, index) -> Optional.ofNullable(rates(rs)), categoryId);
        return found.isEmpty() ? null : found.getFirst().orElse(null);
    }
    public void updateSurcharges(String categoryId, SurchargeRates r) {
        jdbc.update("update vehicle_categories set fee_fuel_step=?,fee_cleaning=?,fee_odor=? where id=?", r.fuelStepVnd(), r.cleaningVnd(), r.odorVnd(), categoryId);
    }
    private static SurchargeRates rates(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new SurchargeRates(rs.getObject("fee_fuel_step", Long.class), rs.getObject("fee_cleaning", Long.class), rs.getObject("fee_odor", Long.class)).orNull();
    }
    private static final String DISCOUNTS = "select id,discount_7_days,discount_14_days,discount_30_days from vehicle_categories";
    /** PRICE-1: long-rental discounts by category id; categories without any are left out. */
    public java.util.Map<String, LongRentalDiscounts> discounts() {
        var result = new java.util.HashMap<String, LongRentalDiscounts>();
        jdbc.query(DISCOUNTS, rs -> { var list = discounts(rs); if (list != null) result.put(rs.getString("id"), list); });
        return result;
    }
    public LongRentalDiscounts discounts(String categoryId) {
        var found = jdbc.query(DISCOUNTS + " where id=?", (rs, index) -> Optional.ofNullable(discounts(rs)), categoryId);
        return found.isEmpty() ? null : found.getFirst().orElse(null);
    }
    public void updateDiscounts(String categoryId, LongRentalDiscounts d) {
        jdbc.update("update vehicle_categories set discount_7_days=?,discount_14_days=?,discount_30_days=? where id=?", d.days7(), d.days14(), d.days30(), categoryId);
    }
    private static LongRentalDiscounts discounts(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new LongRentalDiscounts(rs.getObject("discount_7_days", Integer.class), rs.getObject("discount_14_days", Integer.class), rs.getObject("discount_30_days", Integer.class)).orNull();
    }
    private static final String RATES = "select id,weekend_percent,holiday_percent from vehicle_categories";
    /** PRICE-2: weekend and holiday percents by category id; categories without any are left out. */
    public java.util.Map<String, DayRates> dayRates() {
        var result = new java.util.HashMap<String, DayRates>();
        jdbc.query(RATES, rs -> { var rates = dayRates(rs); if (rates != null) result.put(rs.getString("id"), rates); });
        return result;
    }
    public DayRates dayRates(String categoryId) {
        var found = jdbc.query(RATES + " where id=?", (rs, index) -> Optional.ofNullable(dayRates(rs)), categoryId);
        return found.isEmpty() ? null : found.getFirst().orElse(null);
    }
    public void updateDayRates(String categoryId, DayRates r) {
        jdbc.update("update vehicle_categories set weekend_percent=?,holiday_percent=? where id=?", r.weekend(), r.holiday(), categoryId);
    }
    private static DayRates dayRates(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new DayRates(rs.getObject("weekend_percent", Integer.class), rs.getObject("holiday_percent", Integer.class)).orNull();
    }
    public void insert(String kind, String id, String name) {
        jdbc.update("insert into " + table(kind) + "(id,name) values (?,?)", id, name);
    }
    public void update(String kind, String id, String name) {
        jdbc.update("update " + table(kind) + " set name=? where id=?", name, id);
    }
    public long usage(String kind, String id) {
        String query = switch (kind) {
            case "vehicle-brands" -> "select count(*) from vehicles where brand_id=?";
            case "vehicle-categories" -> "select count(*) from vehicles where category_id=?";
            case "amenities" -> "select count(*) from vehicle_amenities where amenity_id=?";
            default -> throw DomainException.bad("Danh mục không hợp lệ.");
        };
        return jdbc.queryForObject(query, Long.class, id);
    }
    public void delete(String kind, String id) {
        jdbc.update("delete from " + table(kind) + " where id=?", id);
    }
}
