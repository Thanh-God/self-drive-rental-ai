package com.carrental.modules.operation.repository;

import com.carrental.modules.operation.entity.IncidentCase;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;
import jakarta.persistence.LockModeType;

public interface IncidentCaseRepository extends JpaRepository<IncidentCase, String> {
    @Query("select c from IncidentCase c where c.noticeNumber is not null and c.bookingId in (select b.id from Booking b where b.userId=:userId) order by c.reportedAt desc, c.id")
    java.util.List<IncidentCase> findNoticesForUser(@Param("userId") String userId);
    @Query("select c from IncidentCase c where c.claimDueDate is not null and c.bookingId in (select b.id from Booking b where b.userId=:userId) order by c.reportedAt desc, c.id")
    java.util.List<IncidentCase> findClaimsForUser(@Param("userId") String userId);
    /** Reports the customer sent that nobody has assessed yet, on bookings picked up or returned at one of these branches; newest first. */
    @Query("select c from IncidentCase c, Booking b where b.id=c.bookingId and c.status='OPEN' and c.noticeNumber is null and c.reportedBy=b.userId and (b.pickupBranchId in :branches or b.returnBranchId in :branches) order by c.reportedAt desc, c.id")
    java.util.List<IncidentCase> findOpenCustomerReports(@Param("branches") java.util.Collection<String> branches);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select e from IncidentCase e where e.id = :id")
    java.util.Optional<IncidentCase> lock(@Param("id") String id);
}
