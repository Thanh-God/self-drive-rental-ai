package com.carrental.modules.operation.service;

import com.carrental.exception.DomainException;
import com.carrental.modules.branch.service.BranchService;
import com.carrental.modules.vehicle.entity.Vehicle;
import com.carrental.modules.vehicle.service.ServicePlan;
import com.carrental.modules.vehicle.service.VehicleService;
import com.carrental.security.Actor;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * MAINT-1 (user decision 26/12/2026): reminds Admin and the branch holding the car of its periodic service. The current
 * distance is the reading of the car's latest handover or return record. Nothing here locks a car or touches a booking.
 */
@Service
public class ServiceReminderService {
    private static final ZoneId VIETNAM = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final long MAX_KM = 10_000_000L;
    public record Row(String id, String name, String plate, String currentBranchId, String status, long version, int everyKm, int everyMonths,
                      Long lastKm, LocalDate lastOn, Long currentKm, Instant currentKmAt, ServicePlan.Due due, List<ServicePlan.Entry> history) {}
    public record PlanInput(Integer everyKm, Integer everyMonths, Long lastKm, LocalDate lastOn, Long expectedVersion) {}
    public record DoneInput(Long km, LocalDate on, Long expectedVersion) {}
    private record Reading(long km, Instant at) {
        LocalDate day() { return at.atZone(VIETNAM).toLocalDate(); }
    }
    private final VehicleService vehicles;
    private final BranchService branches;
    private final JdbcTemplate jdbc;
    private final Clock clock;
    public ServiceReminderService(VehicleService vehicles, BranchService branches, JdbcTemplate jdbc, Clock clock) {
        this.vehicles = vehicles; this.branches = branches; this.jdbc = jdbc; this.clock = clock;
    }

    /** Admin sees every car; Staff the cars standing at their branches. */
    @Transactional(readOnly = true)
    public List<Row> schedule(Actor actor) {
        if (!actor.is("ADMIN")) actor.require("STAFF");
        var own = new HashMap<String, Boolean>();
        var cars = vehicles.all().stream().filter(v -> actor.is("ADMIN") || own.computeIfAbsent(v.currentBranchId, branch -> branches.assigned(actor, branch))).toList();
        var readings = readings(null);
        return cars.stream().map(v -> row(v, readings.get(v.id))).toList();
    }

    /** Admin enters or corrects the interval and the last service. */
    @Transactional
    public Row plan(Actor actor, String id, PlanInput input) {
        actor.require("ADMIN");
        if (input == null || input.everyKm() == null || input.everyKm() < 500 || input.everyKm() > 50_000) throw DomainException.bad("Chu kỳ bảo dưỡng phải từ 500 đến 50.000 km.");
        if (input.everyMonths() == null || input.everyMonths() < 1 || input.everyMonths() > 36) throw DomainException.bad("Chu kỳ bảo dưỡng phải từ 1 đến 36 tháng.");
        if ((input.lastKm() == null) != (input.lastOn() == null)) throw DomainException.bad("Nhập cả số km và ngày bảo dưỡng gần nhất, hoặc để trống cả hai.");
        var car = vehicles.lock(id);
        var reading = readings(id).get(id);
        if (input.lastKm() != null) {
            check(input.lastKm(), input.lastOn());
            if (reading != null && input.lastOn().isBefore(reading.day()) && input.lastKm() > reading.km())
                throw DomainException.bad("Số km bảo dưỡng lớn hơn số km ghi sau đó (" + km(reading.km()) + " km). Kiểm tra lại số km hoặc ngày.");
            if (reading != null && input.lastOn().isAfter(reading.day()) && input.lastKm() < reading.km())
                throw DomainException.bad("Số km bảo dưỡng nhỏ hơn số km đã ghi trước đó (" + km(reading.km()) + " km). Kiểm tra lại số km hoặc ngày.");
        }
        return row(vehicles.applyService(actor, car.id, input.expectedVersion(), "SET", new ServicePlan(input.everyKm(), input.everyMonths(), input.lastKm(), input.lastOn())), reading);
    }

    /** "Đã bảo dưỡng": Admin, or Staff of the branch where the car stands. */
    @Transactional
    public Row done(Actor actor, String id, DoneInput input) {
        var car = vehicles.lock(id);
        if (!actor.is("ADMIN")) branches.requireStaff(actor, car.currentBranchId);
        if (input == null || input.km() == null || input.on() == null) throw DomainException.bad("Cần nhập số km và ngày bảo dưỡng.");
        check(input.km(), input.on());
        var reading = readings(id).get(id);
        var plan = vehicles.servicePlan(car);
        long known = plan.known(reading == null ? null : reading.km());
        if (input.km() < known) throw DomainException.bad("Số km không được nhỏ hơn số đã biết (" + km(known) + " km).");
        if (plan.lastOn() != null && input.on().isBefore(plan.lastOn())) throw DomainException.bad("Ngày bảo dưỡng không được trước lần bảo dưỡng gần nhất.");
        return row(vehicles.applyService(actor, id, input.expectedVersion(), "DONE", new ServicePlan(plan.everyKm(), plan.everyMonths(), input.km(), input.on())), reading);
    }

    private void check(long km, LocalDate on) {
        if (km < 0 || km > MAX_KM) throw DomainException.bad("Số km phải là số nguyên không âm hợp lệ.");
        if (on.getYear() < 2000 || on.isAfter(today())) throw DomainException.bad("Ngày bảo dưỡng không hợp lệ hoặc ở tương lai.");
    }
    private LocalDate today() { return clock.instant().atZone(VIETNAM).toLocalDate(); }
    private static String km(long value) { return String.format(java.util.Locale.GERMANY, "%,d", value); }

    private Row row(Vehicle v, Reading reading) {
        var plan = vehicles.servicePlan(v);
        var history = new java.util.ArrayList<>(vehicles.serviceHistory(v)); java.util.Collections.reverse(history);
        Long current = reading == null ? null : reading.km();
        return new Row(v.id, v.name, v.plate, v.currentBranchId, v.status, v.version, plan.everyKm(), plan.everyMonths(), plan.lastKm(), plan.lastOn(),
            current, reading == null ? null : reading.at(), plan.due(current, today()), history.stream().limit(10).toList());
    }

    /** Latest reading of each car, or of one car. A swapped booking points at the car that was really handed over. */
    private Map<String, Reading> readings(String vehicleId) {
        var latest = new HashMap<String, Reading>();
        String sql = "select b.vehicle_id, r.odometer_km, r.occurred_at from vehicle_handover_records r join bookings b on b.id=r.booking_id where r.odometer_km is not null"
            + (vehicleId == null ? "" : " and b.vehicle_id=?") + " order by r.occurred_at, r.odometer_km";
        jdbc.query(sql, rs -> { latest.put(rs.getString(1), new Reading(rs.getLong(2), rs.getTimestamp(3).toInstant())); },
            vehicleId == null ? new Object[0] : new Object[]{vehicleId});
        return latest;
    }
}
