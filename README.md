# Bóng Đá Số Châu Âu (`/updatebds`)

Hệ thống tự động cập nhật **lịch thi đấu bóng đá Châu Âu hôm nay**, **tỷ lệ cược Châu Âu (1X2 Decimal)**, **lịch sử đối đầu từ năm 2005 đến nay** và **thống kê 10 trận gần nhất kèm tỷ lệ thắng thua kèo**.

## Xem Online

Trang web tĩnh được xuất bản trực tiếp qua GitHub Pages:
👉 **https://vietht18995.github.io/bongdaso/**

## Tính năng chính

1. **Lịch thi đấu & Tỷ lệ cược Châu Âu (1X2)**
   - Bao phủ các giải hàng đầu Châu Âu: Champions League, Europa League, Conference League, Premier League, La Liga, Bundesliga, Serie A, Ligue 1, Eredivisie, Primeira Liga, Jupiler Pro League, Süper Lig, Scottish Premiership, Super League Greece cùng các giải hạng Nhì/Ba (Championship, La Liga 2, 2. Bundesliga, Serie B, Ligue 2, League One/Two).
   - Hiển thị giờ thi đấu theo **Giờ Việt Nam (GMT+7)**, tỷ lệ Châu Âu `1 - X - 2`, biến động kèo so với kèo mở, xác suất ngụ ý (%) và Tài/Xỉu.
2. **Lịch sử đối đầu từ năm 2005 (H2H)**
   - Dữ liệu tổng hợp từ mùa giải `2005/06` đến mùa giải hiện tại (~146.000+ trận đấu Châu Âu) từ `football-data.co.uk`.
   - Hiển thị đầy đủ tỷ số (FT & H1), tỷ lệ cược Châu Âu 1X2 lúc đó, lọc riêng cùng sân nhà/khách, và thống kê tỷ lệ cửa trên thắng kèo.
3. **10 trận gần nhất & Tỷ lệ thắng thua kèo**
   - Lịch sử 10 trận gần nhất cho cả đội nhà và đội khách.
   - Đánh giá rõ từng trận: Kết quả (`T`/`H`/`B`), tỷ lệ Châu Âu trận đó, vai trò (`Cửa trên`/`Cửa dưới`), **có thắng kèo 1X2 hay không**, cùng tổng kết **tỷ lệ thắng (%)** và **lãi/lỗ (ROI)**.

## Cách cập nhật dữ liệu

### 1. Dùng skill `/updatebds`
Gõ `/updatebds` trong cuộc trò chuyện — trợ lý sẽ tự động cập nhật dữ liệu lịch sử mùa hiện tại, lấy lịch đấu & tỷ lệ cược mới nhất, build lại dữ liệu web và push lên GitHub Pages.

### 2. Chạy thủ công bằng dòng lệnh
```bash
# Cập nhật lịch đấu hôm nay + ngày mai & làm mới dữ liệu mùa hiện tại
python3 scripts/update_bds.py

# Xây dựng lại toàn bộ kho lịch sử từ năm 2005 (nếu cần)
python3 scripts/build_history.py --force
```

### 3. Tự động cập nhật hằng ngày trên GitHub Actions
Workflow [`.github/workflows/update-daily.yml`](.github/workflows/update-daily.yml) tự động chạy vào lúc **09:00 sáng (GMT+7)** hằng ngày (`0 2 * * *` UTC), cập nhật đầy đủ tỷ lệ **Châu Âu (1X2)** + **Kèo Châu Á (Handicap)** và đẩy thẳng lên GitHub Pages, đồng thời hỗ trợ bấm **Run workflow** thủ công bất cứ lúc nào ngay trên GitHub.