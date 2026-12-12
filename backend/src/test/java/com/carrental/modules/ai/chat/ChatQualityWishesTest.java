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

    // NEWFEATURES F3: when a model was asked for and is booked, a tagged alternative beats a closer price.
    @Test
    void afterTheModelAskedForTaggedCarsComeBeforeACloserPrice() {
        var catalog = List.of(new com.carrental.modules.ai.recommendation.RecommendationService.CatalogModel("m", "Mazda 3", "sedan", 5, "AUTO", 800_000),
            new com.carrental.modules.ai.recommendation.RecommendationService.CatalogModel("near", "Kia K3", "sedan", 5, "AUTO", 790_000),
            new com.carrental.modules.ai.recommendation.RecommendationService.CatalogModel("tagged", "Honda City", "sedan", 5, "AUTO", 600_000));
        var near = new com.carrental.modules.ai.recommendation.RecommendationModels.Item("near", "Kia K3", 5, "AUTO", 3, 2_370_000, 0, 2_370_000, 0, List.of());
        var tagged = new com.carrental.modules.ai.recommendation.RecommendationModels.Item("tagged", "Honda City", 5, "AUTO", 3, 1_800_000, 0, 1_800_000, 0,
            List.of(ChatVehicleSearch.QUALITY_CODE + FUEL));
        var asked = new ChatVehicleModels.Asked("Mazda 3", "Mazda 3", 0);
        assertEquals(List.of("tagged", "near"), ChatVehicleSearch.ordered(List.of(near, tagged), asked, catalog).stream()
            .map(i -> i.vehicleId()).toList());
        assertEquals(List.of("near", "tagged"), ChatVehicleSearch.ordered(List.of(near, new com.carrental.modules.ai.recommendation.RecommendationModels.Item("tagged", "Honda City", 5, "AUTO", 3, 1_800_000, 0, 1_800_000, 0, List.of())), asked, catalog).stream()
            .map(i -> i.vehicleId()).toList(), "without a tag the closer price still comes first");
    }

    // NEWFEATURES F4 and the session: a declined wish takes its "không cần" with it and leaves the search.
    @Test
    void aDeclinedWishIsRemovedWithItsNegationAndLeavesTheSearch() {
        assertEquals("thue xe o da nang", ChatQualityWishes.withoutWishes("thuê xe ở Đà Nẵng, không cần cốp rộng"));
        assertEquals("thue xe o da nang", ChatQualityWishes.withoutWishes("thuê xe ở Đà Nẵng, không muốn tốn xăng"));
        assertEquals(List.of(FUEL), ChatQualityWishes.read("không muốn tốn xăng").tags(), "not spending fuel is the fuel wish itself");
        var r = ChatQualityWishes.read("thôi không cần cốp rộng nữa, vẫn cần tiết kiệm xăng");
        assertEquals(List.of(FUEL), r.tags());
        assertEquals(List.of(TRUNK), r.declined());
        assertEquals(List.of(FUEL), ChatQualityWishes.merged(List.of(TRUNK), r.tags(), r.declined()));
        assertEquals(List.of(TRUNK), ChatQualityWishes.read("không muốn cốp rộng").declined());
        assertEquals(List.of(), ChatQualityWishes.read("không muốn cốp rộng").tags());
    }

    @Test
    void keptTagsMergeWithNewOnesInTheApprovedOrderAndUnknownNamesAreDropped() {
        assertEquals(List.of(FUEL, TRUNK), ChatQualityWishes.merged(List.of(TRUNK, "Hack"), List.of(FUEL)));
        assertEquals(List.of(), ChatQualityWishes.merged(null, List.of()));
    }
}
