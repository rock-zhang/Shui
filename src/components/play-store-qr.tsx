/**
 * Play 商店二维码的展示壳。
 *
 * 必须是**浅底深码**：深色主题下若跟着 token 反色，部分扫码器识别率会明显下降，
 * 所以这里写死白底黑码，不引用任何主题变量。包装层也用白色，避免圆角处透出底色。
 *
 * 尺寸默认 76px（常规页常驻卡片），弹窗里传 148 左右更易扫。
 */
import { PLAY_STORE_QR_PATH, PLAY_STORE_QR_VIEWBOX } from "@/lib/play-store-qr";

export function PlayStoreQr({
  size = 76,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <div className={`rounded-md bg-white p-1.5 ${className ?? ""}`}>
      <svg
        viewBox={`0 0 ${PLAY_STORE_QR_VIEWBOX} ${PLAY_STORE_QR_VIEWBOX}`}
        width={size}
        height={size}
        aria-hidden="true"
        className="block"
      >
        <path
          d={PLAY_STORE_QR_PATH}
          fill="#000000"
          shapeRendering="crispEdges"
        />
      </svg>
    </div>
  );
}
