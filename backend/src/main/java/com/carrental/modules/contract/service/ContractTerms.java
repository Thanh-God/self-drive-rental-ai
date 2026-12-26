package com.carrental.modules.contract.service;

import com.carrental.modules.booking.service.DepositPolicy;
import java.text.NumberFormat;
import java.util.*;

/**
 * L7 (12/11/2026): numbered contract terms built from the booking's own facts (deposit policy, remaining rent, return
 * policy). Contracts issued before keep the terms saved in their snapshot; this text only applies to new contracts.
 */
public final class ContractTerms {
    private ContractTerms() {}
    /** Contracts issued 12/11–25/12/2026 keep their own text and version. L7 does not need the customer's acceptance; L8 does. */
    public static final String VERSION_L7 = "contract-2026-11-12", VERSION_L8 = "contract-2026-11-12-v2";
    /** CONTRACT-1 (25/12/2026): current terms; the contract takes effect when the customer presses "Đồng ý" and handover waits for it. */
    public static final String VERSION = "contract-2026-12-25";
    /** The same terms while the acceptance step is switched off (app.contract-acceptance-enabled=false). */
    public static final String VERSION_DIRECT = "contract-2026-12-25-direct";

    public static boolean acceptanceRequired(String termsVersion) {
        return VERSION.equals(termsVersion) || VERSION_L8.equals(termsVersion);
    }
    /** Contracts whose Điều 10 charges workshop days and gives the customer REPLY_DAYS to answer a claim. */
    public static boolean damageTerms(String termsVersion) {
        return VERSION.equals(termsVersion) || VERSION_DIRECT.equals(termsVersion);
    }
    /** Papers that go with the car at handover; the inspection and insurance dates are printed next to them. */
    public static final List<String> PAPERS = List.of("Bản sao chứng nhận đăng ký xe", "Chứng nhận kiểm định (đăng kiểm)", "Chứng nhận bảo hiểm bắt buộc trách nhiệm dân sự");
    public static final int REPLY_DAYS = 14, MAX_WORKSHOP_DAYS = 10;
    public static final String NOTE = "Mẫu hợp đồng phục vụ đồ án, chưa được thẩm định pháp lý; thông tin bên cho thuê và số hotline là thông tin minh họa.";
    public static final String LESSOR_NAME = "KDrive (dự án thử nghiệm, chưa đăng ký pháp nhân)";

    public record Facts(boolean depositRequired, long depositAmount, String depositPolicy, long remainingRent,
                        boolean rentalBalancePolicy, boolean returnPolicy, String hotline, boolean acceptanceRequired,
                        List<String> surchargeClauses, String childSeats) {
        /** CHILD-1: childSeats names the seats given with the car, null without any. */
        public Facts(boolean depositRequired, long depositAmount, String depositPolicy, long remainingRent,
                     boolean rentalBalancePolicy, boolean returnPolicy, String hotline, boolean acceptanceRequired, List<String> surchargeClauses) {
            this(depositRequired, depositAmount, depositPolicy, remainingRent, rentalBalancePolicy, returnPolicy, hotline, acceptanceRequired, surchargeClauses, null);
        }
        public Facts(boolean depositRequired, long depositAmount, String depositPolicy, long remainingRent,
                     boolean rentalBalancePolicy, boolean returnPolicy, String hotline, boolean acceptanceRequired) {
            this(depositRequired, depositAmount, depositPolicy, remainingRent, rentalBalancePolicy, returnPolicy, hotline, acceptanceRequired, List.of());
        }
        /** Contracts without the website acceptance step (L7 terms). */
        public Facts(boolean depositRequired, long depositAmount, String depositPolicy, long remainingRent,
                     boolean rentalBalancePolicy, boolean returnPolicy, String hotline) {
            this(depositRequired, depositAmount, depositPolicy, remainingRent, rentalBalancePolicy, returnPolicy, hotline, false);
        }
    }
    public record Article(int number, String title, List<String> clauses) {}

    public static String vnd(long amount) {
        return NumberFormat.getIntegerInstance(Locale.forLanguageTag("vi-VN")).format(amount) + " đ";
    }

    /** The short list at the top of the contract. No amounts or dates: those change with an extension or a date change. */
    public static List<String> highlights(Facts f) {
        var c = new ArrayList<String>();
        c.add(ONE_DRIVER);
        if (f.rentalBalancePolicy()) c.add("Trả đủ tiền thuê tại chi nhánh nhận trước khi lấy xe (Điều 2).");
        c.add("Muốn hủy, tự hủy trên hệ thống khi còn ít nhất 24 giờ trước giờ nhận; sau đó liên hệ chi nhánh (Điều 3).");
        c.add("Không chở khách hoặc chở hàng lấy tiền, không cho người khác lái, không cầm cố xe (Điều 5).");
        c.add("Gặp sự cố: dừng xe an toàn, chụp ảnh, gọi hotline " + f.hotline() + " trước khi sửa hoặc kéo xe (Điều 8).");
        c.add("Trầy xước nhỏ do sử dụng bình thường không bị tính tiền; hư hỏng do lỗi của bạn thì bạn chịu phần chưa được chi trả (Điều 9).");
        c.add("Nhận yêu cầu bồi thường, bạn có " + REPLY_DAYS + " ngày để trả lời; khoản này không tự trừ vào tiền cọc (Điều 10).");
        c.add("Trước khi trả xe, lấy lại đồ và xóa điện thoại, địa chỉ của bạn khỏi màn hình xe (Điều 6).");
        return List.copyOf(c);
    }

    public static List<Article> articles(Facts f) {
        var list = new ArrayList<Article>();
        add(list, "Đối tượng hợp đồng",
            "Bên cho thuê giao cho Bên thuê sử dụng chiếc xe nêu tại phần Xe, thời gian và địa điểm, trong thời gian thuê ghi trên hợp đồng; Bên thuê trả tiền thuê và trả lại xe theo thỏa thuận.",
            "Đây là thuê xe tự lái: Bên cho thuê không cung cấp người lái xe dưới bất kỳ hình thức nào.",
            "Xe được nhận tại chi nhánh nhận và trả tại chi nhánh trả ghi trên hợp đồng; điểm trả không tự thay đổi trong chuyến.");
        add(list, PAYMENT_TITLE, payment(f));
        add(list, "Hủy đơn và hoàn cọc", cancellation(f));
        add(list, "Giao và nhận xe", with(childSeats(f), new String[] {
            "Bản sao hai mặt giấy phép lái xe (GPLX) của Bên thuê được lưu kèm hợp đồng.",
            "Trước khi giao xe, nhân viên chi nhánh nhận đối chiếu bản gốc GPLX với bản sao, kiểm tra GPLX còn hiệu lực và còn điểm; không đủ điều kiện thì không giao xe.",
            "Xe được giao kèm: " + String.join("; ", PAPERS).toLowerCase(Locale.forLanguageTag("vi-VN")) + ". Bên thuê giữ các giấy tờ này trong chuyến và trả lại cùng xe.",
            "Hai bên cùng xem xe, ghi lại vết trầy xước có sẵn, mức nhiên liệu hoặc pin và số km. Biên bản bàn giao, biên bản nhận trả và ảnh kèm theo (nếu có) là một phần của hợp đồng và là căn cứ xác định trách nhiệm.",
            "Thời gian giữ xe thực tế tính từ lúc bàn giao đến lúc chi nhánh trả ghi nhận đã nhận lại xe." }));
        add(list, DRIVER_TITLE,
            "Chỉ Bên thuê — người có bản sao GPLX kèm hợp đồng, GPLX phù hợp với xe và còn hiệu lực đến hết thời gian thuê — được điều khiển xe.",
            "Không dùng xe để chở khách hoặc chở hàng lấy tiền, kể cả qua ứng dụng gọi xe, giao hàng.",
            "Không giao xe cho người khác lái; không cho thuê lại, cầm cố, thế chấp hoặc dùng xe làm tài sản bảo đảm.",
            "Không dùng xe vào mục đích trái pháp luật, chở hàng cấm, đua xe, tập lái hoặc kéo xe khác; không điều khiển xe khi trong cơ thể có nồng độ cồn hoặc chất ma túy.",
            "Bên thuê giữ gìn xe và giấy tờ xe, không tự ý thay đổi kết cấu, phụ tùng của xe.",
            "Nhiên liệu, phí cầu đường, bến bãi và phà trong thời gian giữ xe do Bên thuê trả.");
        add(list, "Trả xe", with(f.surchargeClauses(), f.returnPolicy()
            ? new String[] {
                "Bên thuê trả xe tại chi nhánh trả ghi trên hợp đồng.",
                "Trả sớm hoặc trả muộn được xử lý theo chính sách trả xe đã lưu cùng đơn (phần Chính sách trả xe).",
                RETURN_CONDITION, BELONGINGS }
            : new String[] {
                "Bên thuê trả xe đúng thời gian và chi nhánh trả ghi trên hợp đồng.",
                "Muốn trả sớm hoặc trả muộn, Bên thuê liên hệ chi nhánh trước; thay đổi chỉ có hiệu lực khi chi nhánh xác nhận.",
                RETURN_CONDITION, BELONGINGS }));
        add(list, "Vi phạm giao thông (phạt nguội)",
            "Bên thuê chịu trách nhiệm với vi phạm hành chính về giao thông xảy ra trong thời gian giữ xe thực tế, kể cả vi phạm được cơ quan chức năng thông báo sau khi trả xe.",
            "Bên cho thuê thông báo cho Bên thuê kèm thông tin vi phạm (thời điểm, địa điểm, căn cứ) để đối chiếu với thời gian giữ xe theo biên bản.",
            "Vi phạm xảy ra ngoài thời gian giữ xe thực tế không thuộc trách nhiệm của Bên thuê.");
        add(list, "Sự cố trong chuyến",
            "Khi có sự cố, Bên thuê dừng xe ở nơi an toàn, báo ngay cho chi nhánh, hotline " + f.hotline() + " hoặc qua hệ thống, và không tự ý sửa chữa hay kéo xe khi chưa được Bên cho thuê đồng ý, trừ khi cần thiết để bảo đảm an toàn hoặc theo yêu cầu của cơ quan chức năng.",
            "Va chạm: giữ nguyên hiện trường khi pháp luật yêu cầu, gọi cấp cứu 115 hoặc công an 113 nếu có người bị thương hoặc có tranh chấp, chụp ảnh xe và hiện trường, ghi lại thông tin người liên quan.",
            "Xe hỏng kỹ thuật: ngừng chạy khi có đèn cảnh báo nguy hiểm, mất phanh, quá nhiệt hoặc rò rỉ; Bên cho thuê hướng dẫn cách xử lý.",
            "Mất xe hoặc mất giấy tờ xe: báo công an nơi xảy ra và báo Bên cho thuê ngay khi phát hiện; giữ lại giấy xác nhận trình báo.",
            "Tiền cứu hộ do bên gây ra sự cố chịu: Bên cho thuê chịu khi xe hỏng không do lỗi của Bên thuê; Bên thuê chịu khi do lỗi của mình (ví dụ hết nhiên liệu, đổ nhầm nhiên liệu, đi vào đường ngập); bên thứ ba chịu khi do lỗi của họ.");
        add(list, "Hao mòn, hư hỏng và bảo hiểm",
            "Hao mòn tự nhiên không bị tính tiền, ví dụ: xước dăm mờ khi rửa xe, vết đá văng nhỏ không làm nứt kính, lốp mòn đều, nội thất cũ đi do sử dụng bình thường.",
            "Hư hỏng gồm: vết móp, vết xước sâu lộ lớp sơn lót, kính nứt hoặc vỡ, lốp rách hoặc thủng thành lốp, mâm cong hoặc vỡ, nội thất rách hoặc cháy, mất phụ kiện hoặc giấy tờ xe, máy hoặc điện hỏng do ngập nước.",
            "Tình trạng xe lúc trả được đối chiếu với biên bản và ảnh lúc giao (nếu có). Vết đã có lúc giao không tính cho Bên thuê.",
            "Xe có bảo hiểm bắt buộc trách nhiệm dân sự của chủ xe cơ giới còn hiệu lực; bảo hiểm này chi trả thiệt hại gây ra cho người khác theo quy định, không chi trả hư hỏng của chính chiếc xe.",
            "Khoản do bảo hiểm hoặc bên khác chi trả không thu lại từ Bên thuê. Bên thuê chịu phần thiệt hại do lỗi của mình mà không được chi trả, theo hồ sơ sự cố và căn cứ đã ghi nhận.");
        add(list, "Bồi thường và ngày xe nằm xưởng",
            "Yêu cầu bồi thường phải nêu thiệt hại, căn cứ trách nhiệm, chi phí sửa và khoản đã được bảo hiểm hoặc bên khác chi trả. Không tự động khấu trừ tiền cọc để bù thiệt hại.",
            "Nếu xe phải sửa do lỗi của Bên thuê và không cho thuê được, Bên thuê trả thêm cho mỗi ngày xe nằm xưởng một khoản bằng giá thuê một ngày ghi trên hợp đồng, tối đa " + MAX_WORKSHOP_DAYS + " ngày; ngày đã được bảo hiểm hoặc bên khác chi trả thì không tính.",
            "Bên thuê có " + REPLY_DAYS + " ngày kể từ khi nhận yêu cầu để đồng ý, hỏi thêm hoặc phản đối trên hệ thống. Có phản đối thì Bên cho thuê xem lại căn cứ trước khi yêu cầu thanh toán.");
        add(list, "Trách nhiệm của Bên cho thuê",
            "Giao xe đúng thời gian, đúng chi nhánh, bảo đảm an toàn kỹ thuật; xe có giấy tờ hợp lệ và bảo hiểm bắt buộc còn hiệu lực.",
            f.depositRequired()
                ? "Nếu không giao được xe (xe hỏng, không bảo đảm an toàn hoặc lý do từ phía doanh nghiệp), Bên cho thuê liên hệ báo Bên thuê, hủy đơn và hoàn toàn bộ tiền cọc"
                    + (f.rentalBalancePolicy() ? " cùng phần tiền thuê đã thanh toán tại chi nhánh (nếu có)." : ".")
                : f.rentalBalancePolicy()
                    ? "Nếu không giao được xe (xe hỏng, không bảo đảm an toàn hoặc lý do từ phía doanh nghiệp), Bên cho thuê liên hệ báo Bên thuê, hủy đơn và hoàn toàn bộ tiền thuê đã thanh toán tại chi nhánh (nếu có); Bên thuê không phải trả khoản nào."
                    : "Nếu không giao được xe (xe hỏng, không bảo đảm an toàn hoặc lý do từ phía doanh nghiệp), Bên cho thuê liên hệ báo Bên thuê và hủy đơn; Bên thuê không phải trả khoản nào.",
            "Hỗ trợ Bên thuê khi xe gặp sự cố kỹ thuật không do lỗi của Bên thuê.");
        add(list, "Bất khả kháng",
            "Sự kiện bất khả kháng là việc xảy ra khách quan, không thể lường trước và không thể khắc phục dù đã làm mọi cách cần thiết, như thiên tai, dịch bệnh, đường bị cấm hoặc chia cắt.",
            "Bên gặp sự kiện này phải báo ngay cho bên kia, hạn chế thiệt hại, và không chịu trách nhiệm về phần nghĩa vụ không thực hiện được vì sự kiện đó.",
            "Nếu chưa giao xe thì hủy đơn theo Điều 3; nếu đang giữ xe thì hai bên thống nhất qua chi nhánh ngày và nơi trả xe an toàn.");
        add(list, "Chấm dứt trước hạn",
            "Bên cho thuê được yêu cầu Bên thuê trả xe ngay khi Bên thuê giao xe cho người khác lái, chở khách hoặc hàng lấy tiền, cho thuê lại, cầm cố xe, lái xe khi có nồng độ cồn hoặc chất ma túy, đua xe, hoặc dùng xe vào việc trái pháp luật. Bên cho thuê phải nêu rõ lý do và căn cứ.",
            "Bên thuê được trả xe trước hạn khi xe không bảo đảm an toàn mà không do lỗi của mình; tiền thuê của những ngày không dùng được xe do hai bên thống nhất theo hồ sơ sự cố.",
            "Các trường hợp trả xe trước hạn khác áp dụng Điều 6. Trách nhiệm đã phát sinh trước khi chấm dứt vẫn được giải quyết theo hợp đồng.");
        add(list, "Dữ liệu cá nhân",
            "Thông tin cá nhân, ảnh và bản sao GPLX chỉ dùng để xác minh điều kiện thuê, thực hiện hợp đồng và giải quyết sự cố, vi phạm liên quan đến đơn.",
            "Bản sao GPLX kèm hợp đồng chỉ Bên thuê và nhân viên chi nhánh nhận xem được; Bên cho thuê không cung cấp cho bên thứ ba, trừ cơ quan nhà nước có thẩm quyền theo quy định của pháp luật.",
            "Bên thuê được xem và sửa thông tin của mình trong hồ sơ tài khoản, hoặc yêu cầu sửa qua hotline. Nội dung đã ghi trong hợp đồng được giữ nguyên để làm căn cứ.");
        add(list, "Giải quyết tranh chấp",
            "Bên thuê gửi khiếu nại tới chi nhánh hoặc hotline " + f.hotline() + "; Bên cho thuê phản hồi trong 7 ngày làm việc.",
            "Hai bên thương lượng trên cơ sở hợp đồng, biên bản bàn giao, biên bản nhận trả và hồ sơ sự cố.",
            "Nếu không thương lượng được, mỗi bên có quyền yêu cầu Tòa án nhân dân có thẩm quyền giải quyết theo pháp luật Việt Nam.");
        add(list, EFFECT_TITLE, effect(f.acceptanceRequired()));
        return List.copyOf(list);
    }

    static final String DRIVER_TITLE = "Người lái và sử dụng xe", SECOND = "Người lái thứ hai", BRING = "Mang bản gốc GPLX";
    static final String ONE_DRIVER = BRING + " còn hiệu lực và còn điểm khi nhận xe; chỉ người ký hợp đồng được lái (Điều 4, Điều 5).";
    /** DRIVER-1: the short line and the clauses of a contract that names a second driver. Every clause starts with SECOND so they can be taken out again. */
    static String twoDrivers(String name) {
        return BRING + " còn hiệu lực và còn điểm khi nhận xe; chỉ bạn và người lái thứ hai " + name + " được lái, cả hai cùng có mặt lúc nhận xe (Điều 4, Điều 5).";
    }
    static List<String> secondDriver(String name, String number, String grade) {
        return List.of(
            SECOND + " " + name + " (GPLX số " + number + ", hạng " + grade + ") cũng được điều khiển xe trong thời gian thuê. Đây là ngoại lệ của khoản chỉ Bên thuê được lái và các khoản cấm giao xe cho người khác lái. GPLX của người này phải phù hợp với xe và còn hiệu lực đến hết thời gian thuê.",
            SECOND + " phải có mặt với bản gốc GPLX khi nhận xe. Bên thuê vẫn chịu trách nhiệm với Bên cho thuê về tiền thuê, hư hỏng và vi phạm giao thông, kể cả khi người lái thứ hai cầm lái.",
            SECOND + " đã đồng ý để Bên thuê cung cấp thông tin và ảnh GPLX của mình; các dữ liệu này được lưu kèm đơn và chỉ dùng như dữ liệu của Bên thuê.");
    }
    private static final String RETURN_CONDITION = "Xe và giấy tờ được trả trong tình trạng như lúc nhận, trừ hao mòn tự nhiên nêu tại Điều 9.";
    private static final String BELONGINGS = "Trước khi trả xe, Bên thuê lấy lại đồ cá nhân và xóa dữ liệu của mình trên xe (điện thoại đã kết nối, danh bạ, địa chỉ đã lưu). Bên cho thuê báo khi tìm thấy đồ bỏ quên và giữ tại chi nhánh trả để Bên thuê nhận lại.";

    static final String EFFECT_TITLE = "Hiệu lực";
    /** Same wording since L8, so a contract reissued with the acceptance step can take it without touching its other articles. */
    static String[] effect(boolean acceptanceRequired) {
        String unchanged = "Nội dung hợp đồng được lưu nguyên bản tại thời điểm lập và không chỉnh sửa sau đó; thay đổi (nếu có) được ghi nhận bằng biên bản hoặc thao tác riêng trên hệ thống.";
        return acceptanceRequired ? new String[] {
            "Hợp đồng được lập khi đơn được xác nhận và có hiệu lực khi Bên thuê bấm \"Đồng ý\" trên hệ thống; Bên cho thuê chỉ bàn giao xe sau khi Bên thuê đã đồng ý.",
            "Hợp đồng chấm dứt khi đơn hoàn tất hoặc bị hủy.", unchanged }
            : new String[] { "Hợp đồng có hiệu lực từ thời điểm lập (khi đơn được xác nhận) đến khi đơn hoàn tất hoặc bị hủy.", unchanged };
    }

    static final String PAYMENT_TITLE = "Giá thuê và thanh toán";

    /** RENT-4: the payment article after a date change; the deposit was 30% of the rent at the time of booking, not of the new rent. */
    static List<String> rescheduledPayment(Facts f) {
        return Arrays.stream(payment(f)).map(c -> c.replace("(30% tiền thuê)", "(30% tiền thuê lúc đặt)")).toList();
    }

    private static String[] payment(Facts f) {
        var c = new ArrayList<String>();
        c.add("Tiền thuê, phí trả khác chi nhánh (nếu có) và tổng tiền được chốt tại thời điểm lập hợp đồng, tính bằng đồng Việt Nam.");
        if (f.depositRequired()) {
            c.add("Bên thuê đã đặt cọc giữ chỗ " + vnd(f.depositAmount()) + " (30% tiền thuê); khoản cọc được trừ vào tổng tiền.");
            if (f.remainingRent() > 0) c.add(f.rentalBalancePolicy()
                ? "Phần tiền thuê còn lại " + vnd(f.remainingRent()) + " được thanh toán tại chi nhánh nhận trước khi bàn giao xe; nhân viên ghi nhận khoản đã nhận trên hệ thống."
                : "Phần tiền thuê còn lại " + vnd(f.remainingRent()) + " được thanh toán tại chi nhánh theo hướng dẫn của nhân viên.");
        } else {
            // R9: a booking under the remaining-rent policy (L4) pays the whole total before handover, deposit or not.
            c.add(f.rentalBalancePolicy()
                ? "Tổng tiền " + vnd(f.remainingRent()) + " được thanh toán tại chi nhánh nhận trước khi bàn giao xe; nhân viên ghi nhận khoản đã nhận trên hệ thống."
                : "Tổng tiền được thanh toán tại chi nhánh theo hướng dẫn của nhân viên.");
        }
        c.add("Hóa đơn được lập khi đơn hoàn tất và không phải chứng từ chứng minh đã thanh toán.");
        return c.toArray(String[]::new);
    }

    private static String[] cancellation(Facts f) {
        // L9 (Q8): rent already paid at the branch (remaining-rent policy) is refunded in full on any cancellation.
        String paidRent = "Phần tiền thuê đã thanh toán tại chi nhánh trước khi bị hủy được hoàn toàn bộ, kể cả khi hủy sát giờ; đơn đã thanh toán khoản này không bị xử lý là không đến nhận xe.";
        if (!f.depositRequired()) return f.rentalBalancePolicy() ? new String[] {
            "Đơn không có tiền cọc: hủy đơn khi chưa thanh toán không phát sinh khoản hoàn.",
            paidRent,
            "Bên thuê tự hủy trên hệ thống khi còn ít nhất 24 giờ trước giờ nhận xe; sau mốc này, liên hệ chi nhánh nhận.",
            "Khoản hoàn được chuyển trả cho bên thuê và ghi nhận trên hệ thống." } : new String[] {
            "Đơn không có tiền cọc: hủy đơn không phát sinh khoản hoàn.",
            "Bên thuê tự hủy trên hệ thống khi còn ít nhất 24 giờ trước giờ nhận xe; sau mốc này, liên hệ chi nhánh nhận." };
        var c = new ArrayList<String>(List.of(
            "Hủy trước mốc nhận ít nhất 24 giờ (đơn theo ngày lấy đầu ngày nhận): hoàn toàn bộ cọc.",
            "Bên cho thuê từ chối hoặc không giao được xe: hoàn toàn bộ cọc."));
        if (DepositPolicy.fixedCancellationRules(f.depositPolicy())) {
            c.add("Hủy dưới 24 giờ trước mốc nhận (liên hệ nhân viên chi nhánh nhận): hoàn toàn bộ cọc.");
            c.add("Không đến nhận xe và không báo hủy trước khi hết ngày nhận (nhân viên chi nhánh nhận xác nhận đã liên hệ và ghi kênh, thời điểm liên hệ): cọc giữ chỗ không được hoàn; khoản chuyển ngoài cọc (nếu có) được hoàn toàn bộ.");
        } else {
            c.add("Hủy dưới 24 giờ trước mốc nhận hoặc không đến nhận xe: quản trị viên quyết định mức hoàn 0–100%, có ghi lý do.");
        }
        if (f.rentalBalancePolicy()) c.add(paidRent);
        c.add("Khoản hoàn được chuyển trả cho bên thuê và ghi nhận trên hệ thống.");
        return c.toArray(String[]::new);
    }

    /** CHILD-1: only in the contract of a booking that has child seats. */
    private static List<String> childSeats(Facts f) {
        return f.childSeats() == null ? List.of() : List.of("Xe được giao kèm ghế trẻ em, không tính tiền: " + f.childSeats()
            + ". Bên thuê chọn ghế phù hợp với trẻ, lắp và dùng đúng hướng dẫn, trả lại đủ ghế cùng xe; ghế mất hoặc hỏng do lỗi của Bên thuê được xử lý như hư hỏng xe (Điều 9, Điều 10).");
    }
    private static String[] with(List<String> more, String[] clauses) {
        var all = new ArrayList<>(List.of(clauses));
        all.addAll(more);
        return all.toArray(String[]::new);
    }
    private static void add(List<Article> list, String title, String... clauses) {
        list.add(new Article(list.size() + 1, title, List.of(clauses)));
    }
}
