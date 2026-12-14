package com.carrental.modules.ai.chat;

import com.carrental.modules.ai.itinerary.dto.ItineraryPreviewResponse;
import com.carrental.modules.ai.itinerary.service.ItineraryChatPlanner;
import com.carrental.modules.ai.parser.CriteriaResolver;
import com.carrental.modules.booking.service.RentalBranchCatalog;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * C-ITIN-CHAT (14/12/2026): "gợi ý lịch trình 1 ngày ở Đà Nẵng" is answered with a one-day sightseeing plan the
 * backend computes and checks (ItineraryChatPlanner, OSRM, opening hours). This class reads the request (start
 * branch, day, time window) and words the answer from the plan's own figures. No model, no allowance, nothing saved.
 * Anything it cannot read for sure is asked back with a full example sentence; it never guesses a branch or a day.
 */
final class ChatItineraryAdvice {
    /** What the message asks for: a plan with its inputs, or what has to be asked back. */
    enum Need { PLAN, ASK_BRANCH, ASK_DATE, ASK_TIME, DATE_OUT_OF_RANGE, TOO_LATE_TODAY }
    enum Source { TEXT, SESSION, DEFAULT }

    record Request(Need need, String branchId, String branchName, Source branchSource, LocalDate date, Source dateSource,
                   LocalTime start, LocalTime end, String note) {
        static Request ask(Need need) { return new Request(need, null, null, null, null, null, null, null, null); }
    }

    static final int MAX_DAYS_AHEAD = 90;
    static final int MIN_WINDOW_MINUTES = 90;
    static final LocalTime DAY_START = LocalTime.of(8, 0), DAY_END = LocalTime.of(17, 0);
    private static final DateTimeFormatter VN_DATE = DateTimeFormatter.ofPattern("dd/MM/yyyy");

    private static final Pattern ASKS_PLAN = Pattern.compile(
        "\\b(goi y|de xuat|len|lap|xep|tu van|lam giup|giup (minh|toi|em)|cho (minh|toi|em))\\b.*\\b(lich trinh|hanh trinh|lich tham quan|lich di choi)\\b"
        // "có gì chơi", "có chỗ nào tham quan" ask about places in general and keep the knowledge/model path.
        + "|\\b(nen di dau|di dau choi|di choi (o )?dau|tham quan (o )?dau|di dau (trong|het) (1|mot) ngay|"
        + "(choi|tham quan) gi (trong )?(1|mot) ngay)\\b");
    private static final Pattern HOW_TO = Pattern.compile(
        "\\b(cach|lam sao|lam the nao|huong dan|o dau de)\\b.*\\b(lap|luu|xoa|sua|xem|mo|dung)\\b"
        + "|\\b(luu|xoa|sua|huy|xem lai|da luu|danh sach|chia se|in)\\b.*\\b(hanh trinh|lich trinh)\\b");
    /** Asking for a car itself (find/book, seats, gearbox, price) stays with vehicle search; "thuê xe" as context does not. */
    private static final Pattern RENTAL = Pattern.compile(
        "\\b(tim|dat|book|con)\\b.*\\bxe\\b|\\bxe\\b.*\\b(\\d+ cho|so tu dong|so san|con trong|bao nhieu tien|gia)\\b|\\bthue xe (nao|gi)\\b");
    private static final Pattern FUEL = Pattern.compile("\\b(tram (do )?xang|cay xang|do xang|(tram|cho|noi) sac)\\b");

    /** A start phrase: "xuất phát/khởi hành/bắt đầu/đi (từ|ở|tại)", or "từ" not followed by a number or "ngày". */
    private static final Pattern START = Pattern.compile(
        "\\b(?:(?:xuat phat|khoi hanh|bat dau|di)\\s+(?:tu|o|tai)|xuat phat|khoi hanh|tu(?!\\s*(?:\\d|(?:ngay|hom|mai|luc|sang|chieu|van)\\b)))\\s+");
    private static final Pattern SEGMENT_END = Pattern.compile("[,;.!?]|\\b(roi|sau do|ghe|den|toi|qua|sang|va|luc|ngay|tu)\\b");
    private static final Pattern NEGATION = Pattern.compile("\\b(khong|ko|chang|dung|chua)\\s+(\\w+\\s+){0,2}$");
    private static final Pattern START_NEGATED = Pattern.compile("\\b(khong|ko|chang|dung|chua|tru|ngoai)\\b");
    private static final Pattern VISIT_BEFORE = Pattern.compile("\\b(ghe|den|toi|qua|sang|ra|ve)\\s+(\\w+\\s+){0,2}$");
    private static final Pattern PLACE_WORD = Pattern.compile("\\b(o|tai)\\s+(?!(day|nha|dau)\\b)[a-z]");

    /** A written day in any form the date reader knows (d/m, d.m, d-m with or without year, ISO, "ngày N"). */
    private static final Pattern DATE_TOKEN = Pattern.compile("(?<![0-9])(?:\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}\\s*[/.-]\\s*\\d{1,2}(?:\\s*[/.-]\\s*\\d{2,4})?)(?![0-9])"
        + "|\\bngay\\s+\\d{1,2}\\b(?!\\s*[/.-])");
    private static final String TIME = "(\\d{1,2})\\s*(?:h|g|gio|:)\\s*(\\d{2})?";
    private static final Pattern TIME_PAIR = Pattern.compile("(?<![0-9/])" + TIME + "\\s*(?:den|toi|-|–|~)\\s*" + TIME + "(?![0-9])");
    private static final Pattern TIME_START = Pattern.compile("\\b(?:tu|luc|bat dau(?: luc)?|xuat phat(?: luc)?|khoi hanh(?: luc)?)\\s*" + TIME + "(?![0-9])");
    private static final Pattern TIME_ANY = Pattern.compile("(?<![0-9/])" + TIME + "(?![0-9])");
    /** A said hour with its own lead word ("từ 8h đến 17h", "lúc 9h", "đến 17h"): removed before reading place roles. */
    private static final Pattern TIME_PHRASE = Pattern.compile("(?:\\b(?:tu|luc|den|toi)\\s+)?(?<![0-9/])" + TIME
        + "(?:\\s*(?:den|toi|-|–|~)\\s*" + TIME + ")?(?![0-9])");
    /** Replies longer than this are dropped from the chat history the next turn sends back. */
    static final int MAX_REPLY = 1000;

    private ChatItineraryAdvice() {}

    /** True for a request to suggest a sightseeing day; how-to, rental and fuel questions stay with their own paths. */
    static boolean cue(String message) {
        String f = flat(message);
        return ASKS_PLAN.matcher(f).find() && !HOW_TO.matcher(f).find() && !RENTAL.matcher(f).find() && !FUEL.matcher(f).find();
    }

    /**
     * Reads the request. {@code dated} is the message with relative days written as dates (null when the relative
     * day could not be read); {@code sessionBranchId}/{@code sessionDate} come from the vehicle search, if any.
     */
    static Request read(String message, String dated, List<RentalBranchCatalog.Item> active, CriteriaResolver names,
                        String sessionBranchId, String sessionDate, LocalDate today, LocalTime now) {
        String f = flat(message);
        // Branch
        String branchId = null, branchName = null;
        Source branchSource;
        var startAt = startSegment(f);
        if (startAt != null) {
            var found = names.mentioned(startAt, active).candidates();
            // "xuất phát từ không phải KDrive Huế": a negated start is never taken as the start.
            if (found.size() != 1 || START_NEGATED.matcher(startAt).find()) return Request.ask(Need.ASK_BRANCH);
            branchId = found.get(0).id(); branchName = found.get(0).name(); branchSource = Source.TEXT;
        } else {
            var found = names.mentioned(message, active).candidates();
            if (found.size() > 1) return Request.ask(Need.ASK_BRANCH);
            if (found.size() == 1) {
                var item = found.get(0);
                int at = position(f, item, active, names);
                String before = withoutTimePhrases(at < 0 ? "" : f.substring(0, at));
                if (NEGATION.matcher(before).find() || VISIT_BEFORE.matcher(before).find()) return Request.ask(Need.ASK_BRANCH);
                branchId = item.id(); branchName = item.name(); branchSource = Source.TEXT;
            } else {
                if (PLACE_WORD.matcher(withoutTimes(f)).find()) return Request.ask(Need.ASK_BRANCH);
                var session = sessionBranchId == null ? null
                    : active.stream().filter(b -> b.id().equals(sessionBranchId)).findFirst().orElse(null);
                if (session == null) return Request.ask(Need.ASK_BRANCH);
                branchId = session.id(); branchName = session.name(); branchSource = Source.SESSION;
            }
        }
        // Day
        LocalDate date;
        Source dateSource;
        if (dated == null) return Request.ask(Need.ASK_DATE);
        String fd = flat(dated);
        int tokens = count(DATE_TOKEN, withoutTimes(fd));
        var full = CriteriaResolver.fullDates(dated);
        if (tokens > 0) {
            if (full.size() != 1 || tokens != 1) return Request.ask(Need.ASK_DATE);
            date = LocalDate.parse(full.get(0)); dateSource = Source.TEXT;
        } else if (sessionDate != null) {
            try { date = LocalDate.parse(sessionDate); } catch (RuntimeException e) { return Request.ask(Need.ASK_DATE); }
            dateSource = Source.SESSION;
        } else {
            date = today.plusDays(1); dateSource = Source.DEFAULT;
        }
        if (date.isBefore(today) || date.isAfter(today.plusDays(MAX_DAYS_AHEAD))) return Request.ask(Need.DATE_OUT_OF_RANGE);
        // Time window, in minutes of the day; nothing crosses midnight.
        int[] window = window(f);
        if (window == null) return Request.ask(Need.ASK_TIME);
        int start = window[0], end = window[1];
        if (date.equals(today)) {
            int soon = now.getHour() * 60 + now.getMinute() + 15;
            soon = (soon + 14) / 15 * 15;
            start = Math.max(start, soon);
            if (start >= 24 * 60 || end - start < MIN_WINDOW_MINUTES) return Request.ask(Need.TOO_LATE_TODAY);
        }
        return new Request(Need.PLAN, branchId, branchName, branchSource, date, dateSource,
            LocalTime.of(start / 60, start % 60), LocalTime.of(end / 60, end % 60), null);
    }

    /** [start, end) in minutes; null when the hours said cannot make a same-day window. */
    static int[] window(String folded) {
        Matcher pair = TIME_PAIR.matcher(folded);
        if (pair.find()) {
            Integer s = minutes(pair.group(1), pair.group(2)), e = minutes(pair.group(3), pair.group(4));
            if (s == null || e == null || s >= e) return null;
            return new int[] {s, e};
        }
        Matcher single = TIME_START.matcher(folded);
        if (single.find()) {
            Integer s = minutes(single.group(1), single.group(2));
            if (s == null || s > 15 * 60 + 30) return null;
            return new int[] {s, 17 * 60};
        }
        if (TIME_ANY.matcher(folded).find()) return null; // an hour said without saying start or end
        if (folded.matches(".*\\bbuoi sang\\b.*")) return new int[] {8 * 60, 12 * 60};
        if (folded.matches(".*\\bbuoi chieu\\b.*")) return new int[] {13 * 60, 18 * 60};
        return new int[] {8 * 60, 17 * 60};
    }

    private static Integer minutes(String h, String m) {
        int hour = Integer.parseInt(h), minute = m == null ? 0 : Integer.parseInt(m);
        if (hour > 23 || minute > 59) return null;
        return hour * 60 + minute;
    }

    /** The text after the first start phrase, up to the next clause; null when there is no start phrase. */
    static String startSegment(String folded) {
        Matcher m = START.matcher(withoutTimes(folded));
        if (!m.find()) return null;
        String rest = withoutTimes(folded).substring(m.end());
        Matcher stop = SEGMENT_END.matcher(rest);
        String segment = (stop.find() ? rest.substring(0, stop.start()) : rest).strip();
        return segment.isEmpty() ? null : segment;
    }

    private static int position(String folded, RentalBranchCatalog.Item item, List<RentalBranchCatalog.Item> active,
                                CriteriaResolver names) {
        String[] words = folded.split(" ");
        // Earliest word from which the remaining text still names this branch alone.
        for (int i = words.length - 1; i >= 0; i--) {
            String tail = String.join(" ", java.util.Arrays.copyOfRange(words, i, words.length));
            var c = names.mentioned(tail, active).candidates();
            if (c.size() == 1 && c.get(0).id().equals(item.id())) {
                int idx = 0;
                for (int k = 0; k < i; k++) idx += words[k].length() + 1;
                return idx;
            }
        }
        return -1;
    }

    private static String withoutTimePhrases(String folded) {
        String out = TIME_PHRASE.matcher(folded).replaceAll(" ").replaceAll("\\s+", " ");
        return out.isBlank() ? "" : out.stripLeading();
    }

    private static String withoutTimes(String folded) {
        return TIME_ANY.matcher(folded).replaceAll(" ");
    }

    private static int count(Pattern p, String text) {
        int n = 0;
        for (Matcher m = p.matcher(text); m.find(); ) n++;
        return n;
    }

    static String flat(String message) {
        return ChatService.fold(message).replaceAll("[^a-z0-9:/,;.!?~–-]+", " ").replaceAll("\\s+", " ").strip();
    }

    // ---- Replies (backend wording from the plan's own figures) ----

    static String askBack(Need need, List<RentalBranchCatalog.Item> active) {
        String example = "Ví dụ: “Gợi ý lịch trình 1 ngày xuất phát từ KDrive Đà Nẵng ngày 20/12, từ 8h đến 17h”.";
        return switch (need) {
            case ASK_BRANCH -> "Mình lập được lịch tham quan một ngày, xuất phát và quay về cùng một chi nhánh. Bạn xuất phát từ chi nhánh nào"
                + (active.isEmpty() ? "" : " (" + String.join(", ", active.stream().map(RentalBranchCatalog.Item::name).toList()) + ")")
                + "? Bạn gửi lại cả câu kèm chi nhánh nhé. " + example;
            case ASK_DATE -> "Mình chưa đọc chắc được ngày đi (lịch này cho một ngày). Bạn gửi lại cả câu kèm một ngày cụ thể nhé. " + example;
            case ASK_TIME -> "Mình chưa đọc chắc được khung giờ trong ngày (giờ bắt đầu trước giờ kết thúc, không qua nửa đêm, bắt đầu muộn nhất 15:30). Bạn gửi lại cả câu nhé. " + example;
            case DATE_OUT_OF_RANGE -> "Lịch tham quan chỉ lập được cho ngày từ hôm nay đến " + MAX_DAYS_AHEAD + " ngày tới. Bạn chọn ngày khác và gửi lại cả câu nhé. " + example;
            case TOO_LATE_TODAY -> "Khung giờ còn lại của hôm nay không đủ cho một lịch tham quan (cần ít nhất " + MIN_WINDOW_MINUTES
                + " phút). Bạn thử ngày mai hoặc khung giờ khác và gửi lại cả câu nhé. " + example;
            case PLAN -> throw new IllegalArgumentException("not an ask-back");
        };
    }

    static String reply(Request q, ItineraryChatPlanner.Outcome outcome) {
        String head = "lịch tham quan ngày " + VN_DATE.format(q.date())
            + (q.dateSource() == Source.DEFAULT ? " (bạn chưa nêu ngày nên mình lấy ngày mai)" : q.dateSource() == Source.SESSION ? " (ngày nhận xe trong tìm kiếm)" : "")
            + ", xuất phát và quay về " + q.branchName() + (q.branchSource() == Source.SESSION ? " (chi nhánh nhận trong tìm kiếm)" : "")
            + ", khung " + hhmm(q.start()) + "–" + hhmm(q.end());
        String edit = "Muốn chỉnh hoặc lưu, bạn mở mục \"Lập hành trình\" và nhập lại tiêu chí.";
        return switch (outcome.kind()) {
            case VALIDATED -> plan(head, outcome.plan(), edit);
            case NO_CANDIDATE -> "Mình chưa lập được " + head + ": danh mục KDrive chưa có địa điểm nào đủ giờ mở cửa và thời lượng tham quan được kiểm chứng cho ngày đó. " + edit;
            case NEEDS_DATA -> "Mình chưa lập được " + head + " vì dữ liệu địa điểm còn thiếu (giờ mở cửa hoặc thời lượng chưa được kiểm chứng). " + edit;
            case NOT_FOUND -> notFound(head, outcome, edit);
            case UNAVAILABLE -> unavailable(head, outcome.reason(), edit);
        };
    }

    /** Routing or time budget: try again later. Any other reason is the backend's own refusal text, shown as it is. */
    private static String unavailable(String head, String reason, String edit) {
        if (reason == null || reason.isBlank() || ItineraryChatPlanner.BUDGET.equals(reason) || ItineraryChatPlanner.ROUTING.equals(reason))
            return "Dịch vụ tính đường lái xe chưa phản hồi kịp, nên mình chưa lập được " + head + ". Bạn thử lại sau ít phút. " + edit;
        return "Mình chưa lập được " + head + ": " + reason.strip() + " " + edit;
    }

    private static String notFound(String head, ItineraryChatPlanner.Outcome outcome, String edit) {
        var text = new StringBuilder("Với các điểm gần chi nhánh mình đã thử (" + outcome.tries() + " điểm xuất phát), chưa có lịch nào vừa ")
            .append(head).append(" và giờ mở cửa.");
        var plan = outcome.plan();
        if (plan != null) {
            for (var s : plan.suggestions()) {
                if (ItineraryPreviewResponse.SUGGEST_LATER_END.equals(s.kind()) || ItineraryPreviewResponse.SUGGEST_EARLIER_START.equals(s.kind())) {
                    text.append(" Khung ").append(s.startTime()).append("–").append(s.endTime()).append(" thì lập được.");
                    break;
                }
            }
        }
        return text.append(" ").append(edit).toString();
    }

    /** Full wording first; if it would not stay in the chat history, drop per-leg drive times, then shorten names. */
    private static String plan(String head, ItineraryPreviewResponse p, String edit) {
        String text = plan(head, p, edit, true, Integer.MAX_VALUE);
        if (text.length() > MAX_REPLY) text = plan(head, p, edit, false, Integer.MAX_VALUE);
        for (int names = 60; text.length() > MAX_REPLY && names >= 20; names -= 10) text = plan(head, p, edit, false, names);
        return text;
    }

    private static String plan(String head, ItineraryPreviewResponse p, String edit, boolean legs, int nameLimit) {
        var text = new StringBuilder("Gợi ý ").append(head).append(":");
        var journey = p.branchJourney();
        if (journey != null && journey.outbound() != null && !p.items().isEmpty())
            text.append("\n- Rời chi nhánh, lái khoảng ").append(journey.outbound().travelMinutes()).append(" phút đến điểm đầu.");
        int i = 1;
        for (var item : p.items()) {
            String name = item.locationName().length() <= nameLimit ? item.locationName()
                : item.locationName().substring(0, nameLimit - 1).stripTrailing() + "…";
            text.append("\n").append(i++).append(". ").append(name).append(": ").append(item.arrival())
                .append("–").append(item.departure());
            if (item.waitMinutes() != null && item.waitMinutes() > 0) text.append(" (chờ mở cửa ").append(item.waitMinutes()).append(" phút)");
            if (legs && item.travelToNextMinutes() != null) text.append(", lái ~").append(item.travelToNextMinutes()).append(" phút tới điểm sau");
        }
        if (journey != null) {
            text.append("\n- Về chi nhánh khoảng ").append(journey.finishTime()).append(". Tổng lái ~").append(journey.totalTravelMinutes())
                .append(" phút, ~").append(km(journey.totalDistanceKm())).append(" km (gồm chặng đi và về chi nhánh).");
        }
        text.append("\nThời gian lái là ước tính của OSRM, giờ mở cửa theo danh mục KDrive; thực tế có thể khác. ").append(edit);
        return text.toString();
    }

    private static String km(double km) {
        return km == Math.rint(km) ? Long.toString((long) km) : String.format(Locale.ROOT, "%.1f", km).replace('.', ',');
    }

    private static String hhmm(LocalTime t) {
        return String.format("%02d:%02d", t.getHour(), t.getMinute());
    }
}
