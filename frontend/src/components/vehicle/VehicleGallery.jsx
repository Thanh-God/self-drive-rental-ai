import { useState } from "react";
import { CarPhoto } from "../common/PageTransition";
import { VehicleVisual } from "./VehicleCard";

// Keying by vehicle prevents a previous vehicle's selection/error leaking into this gallery.
export default function VehicleGallery({ vehicle, children }) {
  return <Gallery key={vehicle.id} vehicle={vehicle}>{children}</Gallery>;
}

function formatAttribution(text) {
  if (!text) return "Chưa cung cấp thông tin nguồn ảnh";
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(urlRegex);
  return parts.map((part, index) => {
    if (urlRegex.test(part)) {
      return (
        <a
          key={index}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="break-all"
        >
          {part}
        </a>
      );
    }
    return part;
  });
}

/** `children` (the name and price) lie over the photo. */
function Gallery({ vehicle, children }) {
  const images = Array.isArray(vehicle.images) ? vehicle.images : [];
  const [selectedId, setSelectedId] = useState(null);
  const selected = images.find((image) => image.id === selectedId) || images[0];
  return (
    <section className="vehicle-gallery" aria-label={`Thư viện ảnh ${vehicle.name}`}>
      <div className="vehicle-stage-photo">
        <CarPhoto vehicleId={vehicle.id}><VehicleVisual vehicle={vehicle} large customSrc={selected?.url} bare /></CarPhoto>
        {children}
      </div>
      <div className="vehicle-gallery-foot wrap">
        {images.length > 1 ? (
          <div className="gallery-thumbnails" role="group" aria-label="Chọn ảnh xe">
            {images.map((image, index) => (
              <button
                key={image.id}
                type="button"
                aria-label={`Xem ảnh ${index + 1}`}
                aria-pressed={selected?.id === image.id}
                onClick={() => setSelectedId(image.id)}
              >
                <img src={image.url} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        ) : null}
        {selected ? (
          <div className="image-credit">
            <p>Ảnh minh họa</p>
            <details>
              <summary>Nguồn ảnh và giấy phép</summary>
              <div>{formatAttribution(selected.attribution)}</div>
            </details>
          </div>
        ) : null}
      </div>
    </section>
  );
}
