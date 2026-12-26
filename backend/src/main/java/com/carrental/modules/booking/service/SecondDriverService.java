package com.carrental.modules.booking.service;

import com.carrental.exception.DomainException;
import com.carrental.modules.booking.entity.Booking;
import com.carrental.modules.booking.repository.BookingRepository;
import com.carrental.modules.branch.service.BranchService;
import com.carrental.modules.user.service.LicenseService;
import com.carrental.modules.vehicle.service.VehicleService;
import com.carrental.security.Actor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import java.time.Clock;
import java.time.LocalDate;
import java.util.Set;

/** DRIVER-1: declaring, reviewing and removing the second driver of a booking whose car is not handed over yet. */
@Service
public class SecondDriverService {
    private final BookingService bookings;
    private final BookingRepository repo;
    private final BranchService branches;
    private final VehicleService vehicles;
    private final LicenseService licenses;
    private final Clock clock;

    public SecondDriverService(BookingService bookings, BookingRepository repo, BranchService branches, VehicleService vehicles, LicenseService licenses, Clock clock) {
        this.bookings = bookings; this.repo = repo; this.branches = branches; this.vehicles = vehicles; this.licenses = licenses; this.clock = clock;
    }

    public record Form(long version, String fullName, String licenseNumber, String scheme, String licenseClass, LocalDate expiresOn, Boolean automaticOnly, Boolean consent) {}
    /** approvedChange: the contract no longer matches who may drive. */
    public record Change(BookingService.View booking, boolean approvedChange, String name) {}

    /** A new declaration replaces one that is still waiting or was sent back; an approved person is removed first, since the contract names them. */
    @Transactional(propagation = Propagation.MANDATORY)
    public BookingService.View declare(Actor customer, String id, Form form, MultipartFile front, MultipartFile back) {
        customer.require("USER");
        String name = text(form.fullName(), 120, "Cần họ tên người lái thứ hai như trên GPLX, tối đa 120 ký tự.");
        String number = text(form.licenseNumber(), 40, "Cần số GPLX của người lái thứ hai, tối đa 40 ký tự.");
        boolean automatic = Boolean.TRUE.equals(form.automaticOnly());
        if (!Boolean.TRUE.equals(form.consent())) throw DomainException.bad("Cần xác nhận người lái thứ hai đã đồng ý cung cấp thông tin và ảnh GPLX.");
        byte[] f = licenses.normalize(front), k = licenses.normalize(back);
        Booking b = lock(customer, id, form.version());
        var old = SecondDriver.of(b);
        if (old != null && SecondDriver.APPROVED.equals(old.status())) throw DomainException.conflict("Đơn đã có người lái thứ hai được duyệt. Bỏ người này trước khi khai người khác.");
        var own = licenses.forBooking(b.userId);
        if (own != null && plain(own.licenseNumber()).equals(plain(number))) throw DomainException.bad("Số GPLX này là của bạn. Hãy nhập GPLX của người lái thứ hai.");
        var driver = new SecondDriver(name, number, form.scheme(), form.licenseClass(), form.expiresOn(), automatic, SecondDriver.PENDING, null, clock.instant(), null, null, null, null);
        if (form.scheme() == null || form.licenseClass() == null) throw DomainException.bad("Chọn hệ và hạng GPLX của người lái thứ hai.");
        b.secondDriver = driver.write();
        SecondDriver.requireFits(b, vehicles.get(b.vehicleId), b.endAt);
        var files = licenses.storePhotos(f, k);
        b.secondDriver = new SecondDriver(name, number, form.scheme(), form.licenseClass(), form.expiresOn(), automatic, SecondDriver.PENDING, null, driver.consentAt(), null, null, files.front(), files.back()).write();
        repo.flush();
        if (old != null) licenses.discardAfterCommit(old.frontPhoto(), old.backPhoto());
        bookings.history(b, b.status, customer, "Khách khai người lái thứ hai " + name + "; chờ chi nhánh nhận duyệt ảnh GPLX.");
        return bookings.view(b);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public Change review(Actor staff, String id, long version, boolean approve, String reason) {
        staff.require("STAFF");
        String why = text(reason, 1000, "Cần ghi kết quả kiểm tra, tối đa 1000 ký tự.");
        Booking b = lock(staff, id, version);
        var d = SecondDriver.of(b);
        if (d == null || !SecondDriver.PENDING.equals(d.status())) throw DomainException.conflict("Không có người lái thứ hai nào chờ duyệt. Vui lòng tải lại đơn.");
        licenses.copiedPhoto(d.frontPhoto()); licenses.copiedPhoto(d.backPhoto()); // a lost file cannot be approved
        if (approve) SecondDriver.requireFits(b, vehicles.get(b.vehicleId), b.endAt);
        b.secondDriver = d.reviewed(approve, why, staff.id(), clock.instant()).write();
        repo.flush();
        bookings.history(b, b.status, staff, approve ? "Duyệt người lái thứ hai " + d.fullName() + "." : "Yêu cầu khai lại người lái thứ hai " + d.fullName() + ". Lý do: " + why);
        return new Change(bookings.view(b), approve, d.fullName());
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public Change remove(Actor actor, String id, long version, String reason) {
        String why = actor.is("STAFF") ? text(reason, 500, "Cần lý do bỏ người lái thứ hai, tối đa 500 ký tự.") : null;
        Booking b = lock(actor, id, version);
        var d = SecondDriver.of(b);
        if (d == null) throw DomainException.conflict("Đơn không có người lái thứ hai.");
        b.secondDriver = null;
        repo.flush();
        licenses.discardAfterCommit(d.frontPhoto(), d.backPhoto()); // this person never drove, so nothing of theirs is kept
        bookings.history(b, b.status, actor, why == null ? "Khách bỏ người lái thứ hai " + d.fullName() + "." : "Bỏ người lái thứ hai " + d.fullName() + ". Lý do: " + why);
        return new Change(bookings.view(b), SecondDriver.APPROVED.equals(d.status()), d.fullName());
    }

    /** For the booking's own customer and Staff of the pickup branch only. */
    @Transactional(readOnly = true)
    public byte[] photo(Actor actor, String id, String side) {
        Booking b = allowed(actor, bookings.require(actor, id));
        var d = SecondDriver.of(b);
        if (d == null) throw DomainException.missing();
        return licenses.copiedPhoto(switch (side) { case "front" -> d.frontPhoto(); case "back" -> d.backPhoto(); default -> throw DomainException.missing(); });
    }

    private Booking lock(Actor actor, String id, long version) {
        Booking b = bookings.lockDepositBooking(id);
        bookings.require(actor, id);
        allowed(actor, b);
        if (b.version != version) throw DomainException.conflict("Đơn đã thay đổi. Vui lòng tải lại.");
        if (!Set.of("PENDING", "CONFIRMED").contains(bookings.effective(b)) || !clock.instant().isBefore(VehicleSwapPolicy.cutoff(b)))
            throw DomainException.conflict("Chỉ thêm hoặc bỏ người lái thứ hai trước khi giao xe.");
        return b;
    }
    private Booking allowed(Actor actor, Booking b) {
        if (actor.is("USER")) { if (!actor.id().equals(b.userId)) throw DomainException.missing(); }
        else branches.requireStaff(actor, b.pickupBranchId);
        return b;
    }
    private static String text(String value, int max, String message) {
        if (value == null || value.isBlank() || value.strip().length() > max) throw DomainException.bad(message);
        return value.strip();
    }
    private static String plain(String number) { return String.valueOf(number).replaceAll("[^A-Za-z0-9]", "").toUpperCase(java.util.Locale.ROOT); }
}
