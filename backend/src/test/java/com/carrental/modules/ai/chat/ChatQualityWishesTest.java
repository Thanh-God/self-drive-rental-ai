package com.carrental.modules.ai.chat;

import static org.junit.jupiter.api.Assertions.*;

import java.util.List;
import org.junit.jupiter.api.Test;

/** P8: quality wishes read from the customer's words; three map to approved tags, a few are only named as not sorted. */
class ChatQualityWishesTest {
    static final String FUEL = ChatQualityWishes.FUEL, SEATS = ChatQualityWishes.SEATS, TRUNK = ChatQualityWishes.TRUNK;

    @Test
    void theOwnersExampleReadsFuelAndSeatsAndNamesTheRideWishAsNotSorted() {
        var r = ChatQualityWishes.read("tôi muốn thuê 1 xe 4 chỗ để đi vào Tp HCM , xe phải tiết kiệm nhiên liệu và ghế ngồi êm ái , "
            + "chạy xe trên đường không quá sóc");
        assertEquals(List.of(FUEL, SEATS), r.tags());
        assertEquals(List.of("chạy êm, ít xóc"), r.unsupported());
    }

    @Test
    void otherWordingsWithAndWithoutAccents() {
        assertEquals(List.of(FUEL), ChatQualityWishes.read("xe nao it hao xang mot chut").tags());
        assertEquals(List.of(FUEL), ChatQualityWishes.read("cần xe đỡ tốn nhiên liệu").tags());
        assertEquals(List.of(SEATS), ChatQualityWishes.read("muốn xe rộng rãi, đi xa không mỏi").tags());
        assertEquals(List.of(TRUNK), ChatQualityWishes.read("nhà mình mang nhiều hành lý").tags());
        assertEquals(List.of(TRUNK), ChatQualityWishes.read("cop to de cho duoc vali").tags());
        assertEquals(List.of("động cơ mạnh", "xe đời mới"), ChatQualityWishes.read("muốn xe máy khỏe, đời mới").unsupported());
    }

    @Test
    void declinedWishesAndOrdinaryWordsAreNotRead() {
        assertEquals(List.of(), ChatQualityWishes.read("không cần cốp rộng đâu, tiết kiệm chi phí là được").tags());
        assertEquals(List.of(SEATS), ChatQualityWishes.read("khỏi cần tiết kiệm xăng, chỉ cần ghế êm").tags());
        for (String m : List.of("cho mình thuê xe 7 chỗ", "đổi ngày trả sang 27/10", "ghế trẻ em có không", "phí đổ xăng bao nhiêu"))
            assertFalse(ChatQualityWishes.read(m).any(), m);
        assertEquals(List.of(), ChatQualityWishes.read("ghế ngồi êm ái").unsupported(), "a seat wish is not also a ride wish");
    }

    @Test
    void wishPhrasesAreBlankedSoTheyDoNotNegateAPlace() {
        assertEquals("tim xe nhan tai da nang", ChatQualityWishes.withoutWishes("Tìm xe nhận tại Đà Nẵng, chạy êm không xóc"));
        assertEquals("khong nhan tai da nang", ChatQualityWishes.withoutWishes("không nhận tại Đà Nẵng"), "a real negation stays");
        assertNull(ChatQualityWishes.withoutWishes(null));
    }

    @Test
    void keptTagsMergeWithNewOnesInTheApprovedOrderAndUnknownNamesAreDropped() {
        assertEquals(List.of(FUEL, TRUNK), ChatQualityWishes.merged(List.of(TRUNK, "Hack"), List.of(FUEL)));
        assertEquals(List.of(), ChatQualityWishes.merged(null, List.of()));
    }
}
