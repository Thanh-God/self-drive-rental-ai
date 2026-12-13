# KDrive — held-out chất lượng xe v2

Đây là bộ v2 viết độc lập để đo sau khi chỉnh luật bằng bộ v1. Bộ dữ liệu gồm 135 tin nhắn giả lập của khách thuê xe tự lái Việt Nam, đánh giá việc nhận diện ba nhãn tiện nghi, từ chối nhãn và mong muốn chưa hỗ trợ; không dùng để chỉnh luật trước lần đo held-out.

Viết mới từ đặc tả, không tham khảo bộ v1, mã xử lý hoặc các bài kiểm thử chất lượng. Ưu tiên hoàn cảnh chuyến đi rồi mới nêu yêu cầu, câu nhiều vế, nói vòng, so sánh, đổi ý, phủ định hai lần; xen câu ngắn, tiếng địa phương, không dấu, viết tắt, lỗi dính chữ và emoji.

Mỗi dòng là một tin nhắn độc lập. `nhan` ghi điều khách muốn; `tu_choi` ghi tiêu chí khách nói không cần; nhiều nhãn nối bằng `|`. Khi đổi ý rõ ràng, lấy ý chốt cuối cho từng tiêu chí. Hỏi về khả năng đáp ứng tiện nghi được tính là mong muốn; chỉ kể chuyện hoặc trích tên bộ lọc để hỏi giao diện thì không. Chỉ gán nhu cầu ngụ ý khi câu có căn cứ đủ rõ; trường hợp dễ tranh luận được giải thích ở `ghi_chu`. `ngoai_nhan=1` nghĩa là có mong muốn chất lượng ngoài ba nhãn, cần phản hồi rõ chưa lọc được theo ý đó; không đồng nghĩa toàn bộ tin nhắn không được hỗ trợ.

| Nhóm | Số ca |
|---|---:|
| mot_nhan | 36 |
| nhieu_nhan | 24 |
| tu_choi | 15 |
| ngoai_nhan | 18 |
| tron | 24 |
| khong_mong_muon | 18 |

`mot_nhan` và `nhieu_nhan` chỉ có nhãn muốn; `tu_choi` chỉ có nhãn bị từ chối; `ngoai_nhan` chỉ có mong muốn ngoài nhãn. `tron` kết hợp ít nhất hai loại trong ba loại: muốn nhãn, từ chối nhãn, muốn ngoài nhãn. Số chỗ, hộp số, địa điểm, lịch thuê và giá là thông tin tìm xe thông thường; câu hỏi thuê ghế trẻ em là hỏi phụ kiện, không tự tính thành mong muốn chất lượng.

CSV dùng UTF-8 không BOM, LF, dấu phẩy; ô chứa dấu phẩy hoặc dấu ngoặc kép được trích dẫn theo CSV. Nhãn “Ghế êm, rộng” được chọn khi có nhu cầu về độ êm ghế hoặc không gian ngồi, không bắt buộc cả hai. Độ êm vận hành, độ ồn, chất liệu ghế và các chất lượng khác nằm ngoài ba nhãn.

Giới hạn: dữ liệu tổng hợp, không đại diện tần suất khách thực tế; không kiểm chứng tồn kho, mức tiêu hao hay sức chứa của xe cụ thể. Không xem bộ v1 nên không thể bảo đảm không trùng cách diễn đạt ngẫu nhiên. Một số câu ngụ ý cần người đánh giá đối chiếu ghi chú; kết quả trên bộ này không chứng minh toàn bộ hội thoại hoạt động đúng.

## Chấm

Cùng bộ chấm với v1 (`ChatQualityWishesHeldoutTest`), báo cáo `backend/target/p8-heldout/report-chat-p8-v2.md`. CSV được
khóa SHA-256 trước lần chấm đầu; không chỉnh luật theo bộ này, nếu chỉnh thì bộ này cũng thành regression.

| Luật | Đúng cả ba phần | Nhãn muốn | Nhãn từ chối | Ngoài nhãn |
|---|---|---|---|---|
| Trước P8-RULES (HEAD ffa85d57) | 30/135 | 51/135 | - | - |
| Sau P8-RULES (13/12/2026) | 60/135 (44,4%) | 74/135 | 122/135 | 121/135 |
| P8-MODEL, chỉ Gemini (210010be) | 129/135 | 131/135 | 134/135 | 132/135 |
| P8-MODEL, kết hợp như backend (210010be) | 129/135 (95,6%) | 130/135 | 134/135 | 134/135 |

P8-MODEL đo bằng Gemini thật (gemini-3.5-flash-lite, mỗi câu hỏi một lần) qua `ChatQualityWishesLiveIT` và
`scripts/ai/evaluation/run_p8_live.py`: tin nhắn được hỏi như câu tiếp theo của một lượt tìm xe, có đoạn kiến thức như
khi chạy thật. Dòng "kết hợp" là cách backend dùng: Gemini quyết các nhãn nó nêu, luật bổ sung phần còn lại, Gemini
lỗi thì dùng luật. Prompt không chỉnh theo bộ này. Đây là số đo một lần chạy, có thể dao động giữa các lần gọi.
