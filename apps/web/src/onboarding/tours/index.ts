// SPDX-License-Identifier: GPL-3.0-or-later
// Nội dung các tour của HOLO Workshop. Chỉ là dữ liệu: câu tiếng Việt gốc (dịch ở ../i18n.en.ts) + tên data-tour.
// Thêm tour mới: viết một TourDef, thêm vào TOURS, gắn data-tour="..." (hoặc tour="..." trên Card) vào JSX
// của màn tương ứng, thêm bản dịch tiếng Anh vào ../i18n.en.ts. onboarding.test.ts tự kiểm tra selector.
import type { ChecklistItemDef, JourneyDef, TourDef } from '../types.ts';

const welcome: TourDef = {
  id: 'welcome',
  title: 'Chào mừng đến HOLO Workshop',
  screen: 'Bắt đầu',
  summary: 'Làm quen menu, nút trợ giúp và cách xem lại hướng dẫn.',
  // Trang Hướng dẫn: vai trò nào cũng vào được (tổng quan chỉ dành cho người có quyền xem báo cáo)
  routes: ['/guide'],
  steps: [
    {
      title: 'Chào mừng đến HOLO Workshop',
      body: 'Hướng dẫn sẽ đi lần lượt qua các màn bạn được dùng, theo thứ tự công việc trong xưởng. Bấm Tiếp để xem, Bỏ qua để dừng; mở lại và tiếp tục bất cứ lúc nào ở mục Hướng dẫn.',
    },
    {
      target: ['nav-main', 'nav-mobile-menu'],
      title: 'Menu chính',
      body: 'Các màn của xưởng: đơn hàng, lệnh sản xuất, kế hoạch, mặt hàng và kho, định mức, công đoạn và máy, truy xuất lô, ca thu tiền, báo cáo... Bạn chỉ thấy các màn mà tài khoản được phép dùng.',
      side: 'right',
    },
    {
      target: 'onb-help',
      title: 'Cần trợ giúp?',
      body: 'Nút ❓ ở góc màn hình mở hướng dẫn từ màn đang xem đến hết, hoặc chỉ màn đó. Trang Hướng dẫn trong menu cho xem lại toàn bộ hoặc tiếp tục từ chỗ dừng.',
      side: 'left',
    },
  ],
};

const dashboard: TourDef = {
  id: 'dashboard',
  title: 'Tổng quan',
  screen: 'Tổng quan',
  summary: 'Việc cần làm để bắt đầu, lệnh đang chạy, đơn sắp giao, dở dang và tỷ lệ lỗi.',
  routes: ['/dashboard'],
  perms: ['report.view'],
  steps: [
    {
      target: 'onb-checklist',
      route: '/dashboard',
      optional: true,
      title: 'Việc cần làm để bắt đầu',
      body: 'Danh sách 6 việc tự đánh dấu khi bạn làm xong (tính từ dữ liệu của xưởng). Bấm một việc để được hướng dẫn từng bước.',
      side: 'bottom',
    },
    {
      target: 'dash-stats',
      route: '/dashboard',
      title: 'Số liệu chính',
      body: 'Số lệnh đang chạy và lệnh trễ hạn, đơn chưa giao và đơn phải giao trong 2 ngày, giá trị dở dang, tỷ lệ lỗi 7 ngày và số mặt hàng dưới mức tối thiểu.',
      side: 'bottom',
    },
    {
      target: 'dash-lists',
      optional: true,
      title: 'Việc cần để ý',
      body: 'Đơn sắp tới hạn giao kèm tiến độ giao, và các công đoạn đang có hàng chờ. Bấm vào để mở đơn hoặc lệnh.',
      side: 'top',
    },
  ],
};

const shop: TourDef = {
  id: 'shop',
  title: 'Thông tin xưởng',
  screen: 'Cài đặt xưởng',
  summary: 'Tên, địa chỉ, mã số thuế, tài khoản nhận chuyển khoản, dòng cuối phiếu in.',
  routes: ['/settings'],
  perms: ['settings.manage'],
  steps: [
    {
      target: 'settings-shop',
      route: '/settings',
      title: 'Thông tin xưởng',
      body: 'Điền tên xưởng, địa chỉ, số điện thoại, mã số thuế. Các thông tin này in trên phiếu giao hàng và lệnh sản xuất.',
      side: 'bottom',
    },
    {
      target: 'settings-bank',
      title: 'Tài khoản nhận chuyển khoản',
      body: 'Tài khoản để khách chuyển tiền. Phần mềm không kết nối ngân hàng: thu ngân tự đối chiếu tiền về.',
      side: 'top',
    },
    {
      target: 'settings-save',
      title: 'Lưu',
      body: 'Bấm Lưu thay đổi sau khi sửa. Việc này trong danh sách tự đánh dấu xong khi xưởng đã có số điện thoại hoặc địa chỉ.',
      side: 'left',
    },
  ],
};

const stages: TourDef = {
  id: 'stages',
  title: 'Công đoạn & máy',
  screen: 'Công đoạn & máy',
  summary: 'Tuyến công đoạn, đơn giá giờ công, công đoạn kiểm tra chất lượng, máy và năng lực.',
  routes: ['/stages'],
  perms: ['production.view'],
  steps: [
    {
      target: 'stages-list',
      route: '/stages',
      title: 'Công đoạn',
      body: 'Mỗi công đoạn có thứ tự, đơn giá giờ công để tính chi phí nhân công. Đánh dấu công đoạn kiểm tra chất lượng: chỉ người có quyền kiểm tra mới ghi được sản lượng ở đó.',
      side: 'bottom',
    },
    {
      target: 'machines-list',
      title: 'Máy',
      body: 'Máy gắn với một công đoạn, có số giờ chạy mỗi ngày (năng lực) và chi phí giờ máy. Máy đang bảo trì không tính vào năng lực.',
      side: 'top',
    },
  ],
};

const items: TourDef = {
  id: 'items',
  title: 'Mặt hàng & kho',
  screen: 'Mặt hàng & kho',
  summary: 'Vật tư, bán thành phẩm, thành phẩm; tồn theo lô, nhập kho, hủy và kiểm kê; sổ kho.',
  routes: ['/items'],
  perms: ['production.view'],
  steps: [
    {
      target: 'items-filter',
      route: '/items',
      title: 'Tìm và lọc',
      body: 'Gõ mã hoặc tên, lọc theo vật tư, bán thành phẩm, thành phẩm. Ba tab: Mặt hàng, Lô đang tồn, Sổ kho.',
      side: 'bottom',
    },
    {
      target: 'items-list',
      optional: true,
      title: 'Tồn kho',
      body: 'Tồn là tổng các lô còn lại, không lô nào âm. Mặt hàng dưới mức tối thiểu có nhãn đỏ. Thành phẩm và bán thành phẩm hiện phiên bản định mức đang áp dụng.',
      side: 'top',
    },
    {
      target: 'items-receipt',
      optional: true,
      title: 'Nhập kho theo lô',
      body: 'Mỗi lần nhập là một lô: số lượng, giá, nhà cung cấp, số lô của nhà cung cấp, hạn dùng. Hủy hoặc kiểm kê lô ở tab Lô đang tồn, bắt buộc ghi lý do.',
      side: 'left',
    },
  ],
};

const boms: TourDef = {
  id: 'boms',
  title: 'Định mức (BOM)',
  screen: 'Định mức',
  summary: 'Vật tư và tuyến công đoạn cho 1 sản phẩm, có phiên bản.',
  routes: ['/boms'],
  perms: ['production.view'],
  steps: [
    {
      target: 'bom-items',
      route: '/boms',
      title: 'Chọn sản phẩm',
      body: 'Danh sách bán thành phẩm và thành phẩm kèm phiên bản định mức đang áp dụng.',
      side: 'right',
    },
    {
      target: 'bom-detail',
      optional: true,
      title: 'Một phiên bản định mức',
      body: 'Vật tư cho 1 sản phẩm, tuyến công đoạn với thời gian chuẩn, và giá thành định mức gồm vật tư, nhân công, giờ máy.',
      side: 'top',
    },
    {
      target: 'bom-new',
      optional: true,
      title: 'Đổi định mức',
      body: 'Bản đang áp dụng không sửa được. Tạo phiên bản mới (chép từ bản cũ), sửa rồi bấm Áp dụng; lệnh đã lập vẫn giữ bản cũ.',
      side: 'left',
    },
  ],
};

const salesOrders: TourDef = {
  id: 'sales-orders',
  title: 'Đơn hàng',
  screen: 'Đơn hàng',
  summary: 'Đơn của khách, lập lệnh cho phần thiếu, giao hàng theo lô, thu tiền và công nợ.',
  routes: ['/sales-orders'],
  perms: ['order.view'],
  steps: [
    {
      target: 'so-filter',
      route: '/sales-orders',
      title: 'Lọc đơn',
      body: 'Đơn đang xử lý, trễ hạn, còn nợ, đã giao đủ, đã hủy; tìm theo mã đơn, tên khách hoặc số điện thoại.',
      side: 'bottom',
    },
    {
      target: 'so-list',
      optional: true,
      title: 'Danh sách đơn',
      body: 'Mỗi đơn có hạn giao, tiến độ giao và số còn nợ. Bấm vào đơn để xác nhận, lập lệnh sản xuất cho phần thiếu, giao hàng, thu tiền hoặc hủy.',
      side: 'top',
    },
    {
      target: 'so-new',
      optional: true,
      title: 'Lập đơn',
      body: 'Ghi khách, hạn giao và sản phẩm. Đơn giá lấy theo giá bán; đổi giá hoặc giảm giá cần quyền và phải ghi lý do.',
      side: 'left',
    },
  ],
};

const plan: TourDef = {
  id: 'plan',
  title: 'Kế hoạch & năng lực',
  screen: 'Kế hoạch',
  summary: 'Vật tư còn thiếu cho các lệnh đang mở và tải công đoạn so với năng lực.',
  routes: ['/plan'],
  perms: ['production.plan'],
  steps: [
    {
      target: 'plan-materials',
      route: '/plan',
      title: 'Kiểm vật tư',
      body: 'Cộng phần vật tư còn phải cấp của các lệnh chưa cấp đủ, so với tồn kho và báo thiếu bao nhiêu để mua hoặc làm bán thành phẩm trước.',
      side: 'bottom',
    },
    {
      target: 'plan-capacity',
      title: 'Tải công đoạn',
      body: 'Số phút việc còn lại ở mỗi công đoạn theo thời gian chuẩn, so với năng lực máy và nhân công mỗi ngày, ra số ngày cần.',
      side: 'top',
    },
  ],
};

const workOrders: TourDef = {
  id: 'work-orders',
  title: 'Lệnh sản xuất',
  screen: 'Lệnh sản xuất',
  summary: 'Phát lệnh, cấp vật tư theo lô, ghi sản lượng, nhập kho, quyết toán giá thành.',
  routes: ['/work-orders'],
  perms: ['production.view'],
  steps: [
    {
      target: 'wo-filter',
      route: '/work-orders',
      title: 'Lọc lệnh',
      body: 'Lệnh đang chạy, theo trạng thái hoặc tất cả; tìm theo mã lệnh, sản phẩm, mã đơn.',
      side: 'bottom',
    },
    {
      target: 'wo-list',
      optional: true,
      title: 'Danh sách lệnh',
      body: 'Mỗi lệnh có công đoạn đang có hàng chờ và tiến độ nhập kho. Lệnh quá hạn có nhãn Trễ.',
      side: 'top',
    },
    {
      target: 'wo-new',
      optional: true,
      title: 'Lập lệnh',
      body: 'Chọn sản phẩm có định mức đang áp dụng và số lượng. Lệnh theo đơn hàng thì lập từ màn đơn hàng.',
      side: 'left',
    },
    {
      title: 'Một lệnh đi qua các bước',
      body: 'Phát lệnh (kiểm vật tư, thiếu thì chặn) → cấp vật tư theo lô → ghi sản lượng từng công đoạn: đạt, lỗi, làm lại, giờ máy, giờ công → nhập kho → quyết toán: so giá thành thực tế với định mức.',
    },
  ],
};

const trace: TourDef = {
  id: 'trace',
  title: 'Truy xuất lô',
  screen: 'Truy xuất lô',
  summary: 'Từ một mã lô tìm ngược tới vật tư, nhà cung cấp và xuôi tới khách hàng.',
  routes: ['/trace'],
  perms: ['production.view'],
  steps: [
    {
      target: 'trace-search',
      route: '/trace',
      title: 'Tra một mã',
      body: 'Gõ mã lô, mã lệnh, mã phiếu giao hoặc số lô của nhà cung cấp. Kết quả cho biết lô làm từ lô vật tư nào, đã dùng cho lệnh nào và đã giao cho khách nào.',
      side: 'bottom',
    },
  ],
};

const shift: TourDef = {
  id: 'shift',
  title: 'Ca thu tiền',
  screen: 'Ca thu tiền',
  summary: 'Mở ca, tiền mặt dự kiến, đóng ca đối soát chênh lệch.',
  routes: ['/shift'],
  perms: ['shift.manage'],
  steps: [
    {
      target: 'shift-open',
      route: '/shift',
      optional: true,
      title: 'Mở ca',
      body: 'Nhập tiền mặt đầu ca. Các khoản thu và hoàn tiền của đơn hàng trong ca được cộng vào ca này.',
      side: 'bottom',
    },
    {
      target: 'shift-current',
      optional: true,
      title: 'Trong ca và đóng ca',
      body: 'Tiền mặt dự kiến = đầu ca + thu − hoàn. Cuối ca đếm tiền thực tế, phần mềm ghi chênh lệch.',
      side: 'bottom',
    },
    {
      target: 'shift-history',
      title: 'Các ca trước',
      body: 'Lịch sử ca với tiền dự kiến, tiền đếm thực tế và chênh lệch.',
      side: 'top',
    },
  ],
};

const reports: TourDef = {
  id: 'reports',
  title: 'Báo cáo',
  screen: 'Báo cáo',
  summary: 'Tiến độ, năng suất, tỷ lệ lỗi, hiệu suất máy, giá thành, dở dang, lãi gộp; xuất Excel.',
  routes: ['/reports'],
  perms: ['report.view'],
  steps: [
    {
      target: 'reports-stats',
      route: '/reports',
      title: 'Số liệu kỳ',
      body: 'Chọn khoảng ngày. Doanh thu giao hàng, lãi gộp theo giá vốn từng lô, chênh lệch giá thành thực tế so định mức, công nợ và dở dang.',
      side: 'bottom',
    },
    {
      target: 'reports-cost',
      optional: true,
      title: 'Giá thành từng lệnh',
      body: 'Lệnh đã quyết toán: giá thành định mức và thực tế trên một sản phẩm, chênh lệch. Phía trên có năng suất, tỷ lệ lỗi theo công đoạn và hiệu suất máy.',
      side: 'top',
    },
    {
      target: 'reports-export',
      title: 'Xuất Excel',
      body: 'Tải báo cáo về máy để gửi kế toán hoặc lưu trữ.',
      side: 'left',
    },
  ],
};

export const TOURS: TourDef[] = [welcome, dashboard, shop, stages, items, boms, salesOrders, plan, workOrders, trace, shift, reports];

/**
 * Hành trình đầy đủ theo thứ tự công việc của xưởng: chuẩn bị (thông tin, công đoạn & máy, mặt hàng & kho, định mức)
 * → đơn hàng → kế hoạch → lệnh sản xuất → truy xuất → ca thu tiền → báo cáo. Màn không có quyền thì tự bỏ qua.
 */
export const FULL_JOURNEY: JourneyDef = {
  id: 'journey-full',
  title: 'Hướng dẫn đầy đủ',
  summary: 'Đi lần lượt qua các màn của xưởng, từ khai báo công đoạn, vật tư, định mức tới nhận đơn, lên kế hoạch, chạy lệnh sản xuất, truy xuất lô và xem báo cáo.',
  tourIds: ['welcome', 'dashboard', 'shop', 'stages', 'items', 'boms', 'sales-orders', 'plan', 'work-orders', 'trace', 'shift', 'reports'],
  autoStartRoles: ['owner'],
};
export const JOURNEYS: JourneyDef[] = [FULL_JOURNEY];

/** Checklist người mới (chỉ hiện cho chủ xưởng, xem CHECKLIST_PERM). */
export const CHECKLIST: ChecklistItemDef[] = [
  { id: 'shop-info', title: 'Điền thông tin xưởng', tourId: 'shop', fact: 'shopInfo' },
  { id: 'stages', title: 'Khai báo công đoạn và máy', tourId: 'stages', fact: 'hasStage' },
  { id: 'boms', title: 'Lập định mức cho sản phẩm', tourId: 'boms', fact: 'hasBom' },
  { id: 'first-so', title: 'Nhận đơn hàng đầu tiên', tourId: 'sales-orders', fact: 'hasSalesOrder' },
  { id: 'first-wo', title: 'Chạy lệnh sản xuất đầu tiên', tourId: 'work-orders', fact: 'hasWorkOrder' },
  { id: 'reports', title: 'Xem báo cáo', tourId: 'reports', events: ['visit:/reports'] },
];

/** Quyền cần có để thấy checklist người mới (chủ xưởng). */
export const CHECKLIST_PERM = 'settings.manage';
