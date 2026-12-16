# Task 8.1.a — Một sổ cho những người cùng quản lý chi tiêu

## Nghiệp vụ đã chốt

Mỗi tài khoản sử dụng đúng một sổ đang hoạt động. Ban đầu sổ có một người. Một sổ hỗ trợ 1, 2, 3, 4 hoặc nhiều thành viên hơn. Mỗi lời mời thêm một người, không đặt giới hạn số thành viên theo nghiệp vụ. Khi người được mời đồng ý gộp sổ, mọi thành viên xem được toàn bộ chi tiêu, ghi chú và lịch sử đã gộp, kể cả dữ liệu trước ngày họ tham gia. Giao diện mở thẳng vào sổ hiện tại.

Màn Ghi chép hiển thị lịch sử theo người ghi, với bộ lọc Tất cả, Tôi và từng người ghi. Người đã rời vẫn có thể xuất hiện trong bộ lọc nếu còn bản ghi được giữ trong sổ. Giao dịch và ghi chú giữ người tạo ban đầu sau khi gộp hoặc được người khác chỉnh sửa. Phần của từng người là cách xem dữ liệu trong cùng một sổ và mọi thành viên đều thấy được. Mọi thành viên được sửa giao dịch của nhau. Quyền xoá mềm giữ theo người ghi vì quyết định này chỉ xác nhận quyền sửa.

## Cách dùng

Mở **Cài đặt → Thành viên trong sổ**, nhập email và tạo lời mời. Sao chép liên kết để gửi cho người được mời. Họ mở liên kết, đăng nhập bằng email được mời và xác nhận chia sẻ lịch sử hai chiều. Sau khi tham gia, vào **Ghi chép → Người ghi** để xem theo từng thành viên.

Để ngừng dùng chung, mở **Cài đặt → Thành viên trong sổ → Rời sổ**. Các khoản do người rời ghi vẫn đi theo họ nếu từng được người khác sửa. Các thành viên còn lại tiếp tục dùng sổ hiện tại.

Chủ sổ là người tham gia lâu nhất trong số các thành viên hiện tại. Chủ sổ có thể chọn **Mời rời sổ** cạnh tên thành viên và xác nhận. Thành viên được mời rời giữ các khoản họ đã ghi trong sổ đang dùng mới. Lời mời chưa dùng do họ gửi hoặc nhận trong sổ cũ hết hiệu lực. Nếu chủ sổ tự rời, quyền quản lý chuyển cho thành viên tham gia lâu nhất còn lại.

Để hiện lại ví, mở **Ví → Ví đã ẩn → Xem ví đã ẩn → Khôi phục**. Ví trở lại danh sách và bộ chọn với số dư tính từ lịch sử hiện có.

Với sổ đã tách bằng luồng cũ, cần đối chiếu ví gốc, bản sao và giao dịch phát sinh sau khi tách trước khi trả ví về đúng sổ. Migration chỉ thêm dấu nhận biết ví tham chiếu cho các lần tách mới.

## Contract dự kiến cho mục 7–9 của PROJECT.md

- Dữ liệu dùng Ledger và Membership. Mỗi user có tối đa một membership hoạt động. Không phân loại sổ. Backfill mỗi tài khoản hiện có vào một sổ một người, giữ ngày, tiền VND, ID, người tạo và lịch sử xoá mềm.
- Khi nhận lời mời, gộp sổ một người của người nhận vào sổ của người mời và chuyển membership trong cùng transaction. Khóa hai sổ theo thứ tự ID, kiểm tra lại quyền và trạng thái lời mời. Đề xuất mỗi lời mời thêm một người. Nếu người nhận đang dùng chung với nhóm khác, họ cần rời nhóm đó trước khi nhận lời. Giữ dấu vết sổ nguồn và giao dịch chống trùng để retry không gộp hoặc ghi hai lần.
- Giữ nguyên ví và danh mục tự tạo hoặc đã tuỳ chỉnh của các thành viên. Với danh mục mặc định cùng loại và cấu hình, giữ một mục hoạt động trong sổ, chuyển liên kết giao dịch về mục đó và lưu các mục dư dưới dạng đã ẩn.
- Danh mục mặc định mới có mã nguồn gốc. Với dữ liệu cũ chưa có mã, migration chỉ nhận diện những mục khớp cấu hình gốc gồm loại, tên, biểu tượng, thứ tự và màu. Những mục khác được giữ riêng. Giao dịch cũ giữ số tiền, ghi chú, người ghi và trạng thái xoá mềm sau khi đổi tham chiếu.
- API tài chính suy ra sổ từ membership của phiên. Đề xuất GET /ledger cho sổ hiện tại, POST /ledger/invitations để mời, POST /ledger-invitations/accept để chấp nhận và bộ lọc createdById cho danh sách giao dịch. Chấp nhận ID người ghi xuất hiện trong dữ liệu sổ hiện tại. Phạm vi truy cập được kiểm tra ở server.
- Màn xác nhận lời mời nói rõ lịch sử và ghi chú cũ sẽ hiển thị cho thành viên mới và tất cả thành viên hiện tại. Sau khi nhận, tải lại sổ và xoá cache tài chính cũ. Nếu sổ thay đổi khi một form đang mở, yêu cầu tải lại trước khi ghi.
- Mời từng người bằng liên kết gắn email, hết hạn sau 7 ngày theo đề xuất hiện tại. Khi một người rời, họ giữ các giao dịch và ghi chú do mình ghi, gồm cả mục cũ và mục đã xoá mềm. Các thành viên còn lại tiếp tục dùng sổ hiện tại. Ai sửa lần cuối không làm đổi người ghi. Người rời nhận một sổ đang dùng riêng với các bản ghi của mình. Ví gốc và số dư ban đầu đi theo người sở hữu. Nếu lịch sử của một bên còn tham chiếu ví thuộc bên kia, giữ một bản tham chiếu chỉ đọc với số dư ban đầu bằng 0. Bản này không xuất hiện trong danh sách ví, bộ chọn hoặc mục khôi phục. Chuyển tiền phân theo người tạo và giữ đủ hai ví tham chiếu. Tính lại số dư theo dữ liệu còn lại trong từng sổ.

## Nghiệm thu thiết kế

Các mặc định triển khai được đề xuất cho bản đầu:

- Membership giữ lịch sử tham gia và rời. DB ràng buộc tối đa một membership hoạt động cho mỗi user, còn transaction tạo tài khoản, gộp và rời bảo đảm user luôn có sổ. Mỗi thành viên có quyền mời. Lời mời gắn email đã xác minh, lưu hash token, dùng một lần, có thể thu hồi bởi người mời. Từ chối lời mời còn hiệu lực nếu người mời đã rời sổ hoặc người nhận đang ở nhóm khác mà chưa rời.
- `GET /ledger` trả sổ hiện tại và danh sách thành viên. `POST /ledger/leave` tách người gọi khỏi sổ có nhiều thành viên. Client gửi `X-Ledger-Id` với thao tác ghi tài chính để phát hiện bản nháp cũ. Server vẫn lấy quyền từ membership, kiểm tra scope trong transaction ghi và trả 409 nếu sổ đã đổi. Bộ lọc người ghi chấp nhận ID xuất hiện trong dữ liệu sổ hiện tại, kể cả thành viên đã rời. ID bên ngoài phạm vi trả 404.
- Phạm vi chống ghi trùng gồm sổ, user thao tác, loại thao tác và key. Kiểm tra quyền hiện tại trước khi replay. Gộp và rời giữ record cùng giao dịch liên quan và chỉ replay khi response còn thuộc sổ hiện tại. Kiểm tra quyền và chuyển dữ liệu dưới cùng quy ước khoá để tránh request đang ghi lọt qua lúc thay đổi membership.
- Tên ví và danh mục tự tạo trùng giữa các nguồn được giữ khi gộp. Sau khi một người rời hoặc bị mời rời, sổ đang dùng của họ nhận một bản của mỗi danh mục mặc định đang hoạt động và giữ các tham chiếu lịch sử cần thiết. Tham chiếu bằng ID và ràng buộc cùng sổ, gồm loại danh mục với giao dịch. Rà soát unique index theo tên trước khi gộp. Migration đầu mở rộng schema và backfill nhưng giữ scope v1 để API cũ còn chạy. Chỉ cắt scope cũ sau khi luồng v2 chuyển đủ thao tác đọc/ghi và đã kiểm tra dữ liệu tạo trong giai đoạn chuyển tiếp.

Dùng ít nhất bốn tài khoản đã có lịch sử, trong đó có ví trùng tên và ghi chú cũ. Mời lần lượt để sổ tăng từ 1 lên 2, 3 rồi 4 thành viên. Sau mỗi lần mời, xác nhận mọi thành viên mở cùng sổ, thấy đủ lịch sử và lọc đúng theo người ghi. Tổng VND giữ nguyên giá trị của từng bản ghi, ví và chuyển tiền. Retry lời mời không nhân đôi dữ liệu. Tài khoản ngoài sổ không đọc được ghi chú.
Khi tách, kiểm tra khoản do người kia sửa vẫn về đúng người ghi, không có giao dịch bị nhân đôi, hai bên mất quyền đọc các khoản thuộc sổ bên kia, và nhóm còn lại tiếp tục dùng chung sổ.
