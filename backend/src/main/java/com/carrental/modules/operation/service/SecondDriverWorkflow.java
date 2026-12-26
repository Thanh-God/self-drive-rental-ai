package com.carrental.modules.operation.service;

import com.carrental.modules.booking.service.BookingService;
import com.carrental.modules.booking.service.SecondDriverService;
import com.carrental.modules.contract.service.ContractService;
import com.carrental.security.Actor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/** DRIVER-1: who may drive and the contract that names them change in one transaction, or not at all. */
@Service
public class SecondDriverWorkflow {
    private final SecondDriverService drivers;
    private final ContractService contracts;

    public SecondDriverWorkflow(SecondDriverService drivers, ContractService contracts) { this.drivers = drivers; this.contracts = contracts; }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public BookingService.View declare(Actor customer, String id, SecondDriverService.Form form, MultipartFile front, MultipartFile back) {
        return drivers.declare(customer, id, form, front, back);
    }
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public BookingService.View review(Actor staff, String id, long version, boolean approve, String reason) {
        return reissue(drivers.review(staff, id, version, approve, reason), "Thêm người lái thứ hai ");
    }
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public BookingService.View remove(Actor actor, String id, long version, String reason) {
        return reissue(drivers.remove(actor, id, version, reason), "Bỏ người lái thứ hai ");
    }
    public byte[] photo(Actor actor, String id, String side) { return drivers.photo(actor, id, side); }

    /** A booking still waiting for confirmation has no contract yet; its first one names an approved second driver. */
    private BookingService.View reissue(SecondDriverService.Change change, String action) {
        if (change.approvedChange() && "CONFIRMED".equals(change.booking().status())) contracts.secondDriver(change.booking(), action + change.name() + ".");
        return change.booking();
    }
}
