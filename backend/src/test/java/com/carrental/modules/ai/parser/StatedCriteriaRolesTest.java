package com.carrental.modules.ai.parser;

import static org.junit.jupiter.api.Assertions.*;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** DEMO-H2 (chat-v8 V8-08 pattern, own wording): pickup and return branches stated in one settling sentence. */
class StatedCriteriaRolesTest {
    static final List<String> NAMES = List.of("KDrive Đà Nẵng", "KDrive Hà Nội");

    static Map<String, String> read(String text) { return StatedCriteria.from(text, NAMES); }

    @Test void aSettlingWordAndABareSecondBranchAreRead() {
        for (String text : List.of("Chốt nhận ở Hà Nội ngày 10/03/2027 rồi trả Đà Nẵng ngày 14/03/2027 nhé.",
                "Ok vậy nhận Hà Nội 10/03/2027 rồi trả Đà Nẵng 14/03/2027",
                "Mình chốt nhận xe tại KDrive Hà Nội và trả Đà Nẵng nha")) {
            var fields = read(text);
            assertEquals("KDrive Hà Nội", fields.get(StatedCriteria.PICKUP), text);
            assertEquals("KDrive Đà Nẵng", fields.get(StatedCriteria.RETURN), text);
        }
    }

    @Test void earlierWordingsStillRead() {
        var fields = read("Nhận xe ở Đà Nẵng rồi trả ở Hà Nội");
        assertEquals("KDrive Đà Nẵng", fields.get(StatedCriteria.PICKUP));
        assertEquals("KDrive Hà Nội", fields.get(StatedCriteria.RETURN));
        var one = read("Nhận xe ở Đà Nẵng ngày 10/03/2027");
        assertEquals("KDrive Đà Nẵng", one.get(StatedCriteria.PICKUP));
        assertFalse(one.containsKey(StatedCriteria.RETURN));
    }

    @Test void aChangeOfMindOrAnAlternativeBindsNothing() {
        assertTrue(read("Mình đổi ý, chốt lại nhận Hà Nội rồi trả Đà Nẵng").isEmpty(), "a change of mind is left to the model");
        var choice = read("Chốt nhận ở Hà Nội rồi trả Đà Nẵng hoặc Hà Nội");
        assertEquals("KDrive Hà Nội", choice.get(StatedCriteria.PICKUP));
        assertTrue(choice.containsKey(StatedCriteria.RETURN));
        assertNull(choice.get(StatedCriteria.RETURN), "an alternative return is asked, not guessed");
    }
}
