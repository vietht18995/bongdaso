# Bóng Đá Số Châu Âu (`/updatebds`)

Hệ thống tự động cập nhật **lịch thi đấu bóng đá Châu Âu hôm nay**, **tỷ lệ cược Châu Âu (1X2)**, **Kèo Châu Á 3 độ**, **tỉ số trực tiếp Live**, **đội hình xuất phát trước trận ~45 phút**, **lịch sử đối đầu từ năm 2005**, **10 trận gần nhất** và **Kết quả 10 ngày gần nhất**.

## Xem Online

👉 **https://vietht18995.github.io/bongdaso/**

## Tính năng chính

1. **Lịch thi đấu, Tỷ lệ Châu Âu (1X2) & Kèo Châu Á 3 độ**
   - Bao phủ 22 giải Châu Âu (Cúp C1/C2/C3, Top 5 giải VĐQG, Hà Lan, Bồ Đào Nha, Bỉ, Thổ Nhĩ Kỳ, Hy Lạp, Scotland và các giải hạng Nhì/Ba).
   - **Kèo Châu Á 3 độ** cho từng trận: từ mức chấp thấp **Ăn ít** → **Kèo chính (ăn đủ)** → chấp sâu **Ăn cao** (vd: `-0.25 / -0.50 / -0.75`).
2. **Tỉ số trực tiếp Live & Đội hình xuất phát (~45–60p trước trận)**
   - Tự động đồng bộ tỉ số Live (`● LIVE 64'`, `HT`, `FT`) trực tiếp từ trình duyệt mỗi 45 giây (hoặc bấm **Cập nhật Live**).
   - Bấm vào bất kỳ trận đấu nào → tab **Đội hình & Diễn biến** để xem sơ đồ chiến thuật, 11 cầu thủ đá chính, dự bị, diễn biến bàn thắng/thẻ phạt và thống kê trận đấu.
3. **Lịch sử đối đầu từ năm 2005 (H2H) & 10 trận gần nhất**
   - Kho lịch sử 22 mùa giải Châu Âu (`2005/06` → hiện tại, ~146.000+ trận) từ `football-data.co.uk`.
   - Thống kê đầy đủ tỷ lệ thắng trận, thắng kèo 1X2, thắng kèo Châu Á (ăn đủ / ăn nửa / hòa tiền / thua) và lãi/lỗ ROI.
4. **Kết quả 10 ngày gần nhất**
   - Tab **KQ 10 ngày** lưu toàn bộ kết quả các lượt trận Châu Âu trong 10 ngày gần nhất kèm cửa 1X2 ăn, kết quả Kèo Châu Á và bấm xem lại được đội hình + bàn thắng từng trận.

## Tự động cập nhật

- **Hằng ngày lúc 09:00 sáng (GMT+7)**: Workflow [`.github/workflows/update-daily.yml`](.github/workflows/update-daily.yml) tự chạy trên GitHub Actions và xuất bản lên GitHub Pages.
- **Cập nhật thủ công**: Gõ `/updatebds` trong chat, hoặc chạy `python3 scripts/update_bds.py`, hoặc bấm **Run workflow** trên GitHub Actions.