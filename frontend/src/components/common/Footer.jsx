import { Link } from "react-router-dom";
import { DEMO_MODE } from "../../demo/config";

export default function Footer() {
  return (
    <footer className="site-footer night">
      <div className="wrap">
        <div>
          <p className="site-logo">KDrive</p>
          <p>
            {DEMO_MODE
              ? "Hệ thống cho thuê xe tự lái với bản xem trước gợi ý xe và lập kế hoạch hành trình AI."
              : "Thuê xe tự lái theo hành trình của bạn. Xem xe, kiểm tra giá và theo dõi đơn thuê tại KDrive."}
          </p>
        </div>
        <div>
          <h2>Khám phá</h2>
          <ul>
            <li><Link to="/vehicles">Duyệt xe</Link></li>
            <li><Link to="/rental-guide">Hướng dẫn thuê xe</Link></li>
            <li><a href="/media/vehicles/licenses.html">Nguồn ảnh &amp; giấy phép</a></li>
            {DEMO_MODE ? <li><Link to="/ai/recommend">Gợi ý AI</Link></li> : null}
          </ul>
        </div>
        <div>
          <h2>Trước khi gửi yêu cầu</h2>
          <p>
            {DEMO_MODE
              ? "Bản demo giữ các nghiệp vụ mẫu tách biệt với dữ liệu API."
              : "Chọn chi nhánh nhận và trả theo tuyến đang mở, rồi xem kỹ báo giá. Ảnh xe trên trang là ảnh minh họa cho mẫu xe."}
          </p>
        </div>
      </div>
      <div className="wrap"><small>KDrive, đồ án tốt nghiệp {new Date().getFullYear()}</small></div>
    </footer>
  );
}
