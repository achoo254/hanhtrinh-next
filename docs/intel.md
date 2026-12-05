# Tình báo

Tình báo (tin an ninh) đã chuyển sang app Chat từ 05/12/2026; lúc chuyển, bảng tin của Hành Trình trống nên không có tin nào phải chuyển. Hành Trình không còn
trang `/intel` (giờ là trang 404), không còn tool MCP hay scope `ht:intel` (token IdP chỉ mang scope này bị từ chối
như token không có `ht:read`/`ht:write`), và bảng `intel_items` đã bị xoá (cơ sở dữ liệu được sao lưu trước khi deploy).
