/** What a customer can report during the trip. The API keeps breakdowns and losses as DAMAGE with a cause. */
export const INCIDENT_CHOICES = [
  { value: "ACCIDENT", label: "Va chạm, tai nạn", hint: "Đâm, quẹt, có người bị thương" },
  { value: "BREAKDOWN", label: "Xe hỏng kỹ thuật", hint: "Đèn cảnh báo, chết máy, thủng lốp" },
  { value: "LOSS", label: "Mất đồ, mất giấy tờ xe", hint: "Mất xe, chìa khóa, giấy tờ, phụ kiện" },
];

/** Same order as Điều 8 of the contract: safety first, then proof, then the call, then the report. */
export const INCIDENT_STEPS = {
  ACCIDENT: [
    "Dừng xe ở nơi an toàn, bật đèn cảnh báo và đặt tam giác phản quang phía sau xe.",
    "Có người bị thương thì gọi cấp cứu 115. Có tranh chấp hoặc thiệt hại lớn thì gọi công an 113 và giữ nguyên hiện trường.",
    "Chụp xe, biển số các xe, hiện trường; ghi tên và số điện thoại người liên quan.",
    "Gọi hotline trước khi sửa hoặc kéo xe.",
    "Gửi báo cáo bên dưới để lưu vào đơn.",
  ],
  BREAKDOWN: [
    "Tấp vào nơi an toàn, bật đèn cảnh báo và đặt tam giác phản quang phía sau xe.",
    "Tắt máy nếu có đèn đỏ, mất phanh, quá nhiệt, rò rỉ hoặc mùi khét. Không mở nắp két nước khi máy còn nóng.",
    "Chụp bảng đồng hồ và chỗ hỏng.",
    "Gọi hotline để được hướng dẫn. Đừng tự sửa hoặc gọi kéo xe khi chi nhánh chưa đồng ý.",
    "Gửi báo cáo bên dưới để lưu vào đơn.",
  ],
  LOSS: [
    "Mất xe hoặc giấy tờ xe thì báo công an nơi xảy ra ngay, gọi 113 nếu bị trộm hoặc cướp.",
    "Xin giấy xác nhận trình báo và giữ lại.",
    "Gọi hotline để báo chi nhánh.",
    "Gửi báo cáo bên dưới để lưu vào đơn.",
  ],
};

export const TOW_RULE = {
  ACCIDENT: "Tiền cứu hộ do bên gây ra va chạm chịu.",
  BREAKDOWN: "KDrive chịu tiền cứu hộ khi xe hỏng không do lỗi của bạn. Bạn chịu khi do lỗi của mình, ví dụ hết nhiên liệu, đổ nhầm nhiên liệu hoặc đi vào đường ngập.",
};

/** `kind` and `cause` as the API stores them. */
export const incidentPayloadKind = (choice) =>
  choice === "BREAKDOWN" || choice === "LOSS" ? { kind: "DAMAGE", cause: choice } : { kind: choice };

export const DRIVABLE = [["NO", "Không chạy được"], ["YES", "Vẫn chạy được"], ["UNSURE", "Không chắc, chưa chạy tiếp"]];

export function incidentDescription({ place, drivable, what }) {
  const state = DRIVABLE.find(([value]) => value === drivable)?.[1];
  return [`Nơi xảy ra: ${place.trim()}`, ...(state ? [`Tình trạng xe: ${state}`] : []), what.trim()].join("\n");
}
