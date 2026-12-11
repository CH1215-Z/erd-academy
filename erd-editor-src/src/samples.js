// Sample diagrams. Column spec: [physical, logical, type, flags, default, comment]
// flags: PK NN UQ AI (FK is derived from relations)

function table(id, logical, physical, x, y, cols, color = 'default', comment = '') {
  return {
    id, logical, physical, x, y, color, comment,
    columns: cols.map(([p, l, type, flags = '', def = '', cmt = '', domainId = '']) => ({
      id: `${id}.${p}`,
      physical: p,
      logical: l,
      type,
      domainId,
      pk: /PK/.test(flags),
      nn: /PK|NN/.test(flags),
      uq: /UQ/.test(flags),
      ai: /AI/.test(flags),
      def,
      comment: cmt,
    })),
  };
}

function rel(id, from, to, card, identifying, pairs) {
  return { id, from, to, card, identifying, cols: pairs.map(([a, b]) => ({ parent: `${from}.${a}`, child: `${to}.${b}` })) };
}

function shop() {
  const tables = [
    table('users', '회원', 'users', 440, 60, [
      ['id', '회원번호', 'BIGINT', 'PK AI', '', '', 'd_id'],
      ['email', '이메일', 'VARCHAR(255)', 'NN UQ', '', '로그인 아이디'],
      ['name', '이름', 'VARCHAR(100)', 'NN', '', '', 'd_name'],
      ['phone', '전화번호', 'VARCHAR(20)', ''],
      ['created_at', '가입일시', 'DATETIME', 'NN', 'CURRENT_TIMESTAMP', '', 'd_created'],
    ], 'default', '쇼핑몰 회원'),
    table('orders', '주문', 'orders', 440, 330, [
      ['id', '주문번호', 'BIGINT', 'PK AI', '', '', 'd_id'],
      ['user_id', '회원번호', 'BIGINT', 'NN', '', '', 'd_id'],
      ['status', '주문상태', 'VARCHAR(20)', 'NN', "'READY'", 'READY, PAID, SHIPPED, DONE, CANCEL', 'd_status'],
      ['total_price', '결제금액', 'DECIMAL(10,2)', 'NN', '0', '', 'd_money'],
      ['ordered_at', '주문일시', 'DATETIME', 'NN', 'CURRENT_TIMESTAMP', '', 'd_created'],
    ], 'default', '주문 헤더'),
    table('payments', '결제', 'payments', 840, 330, [
      ['id', '결제번호', 'BIGINT', 'PK AI', '', '', 'd_id'],
      ['order_id', '주문번호', 'BIGINT', 'NN UQ', '', '', 'd_id'],
      ['amount', '금액', 'DECIMAL(10,2)', 'NN', '', '', 'd_money'],
      ['method', '결제수단', 'VARCHAR(30)', 'NN', '', 'CARD, BANK, POINT'],
      ['paid_at', '결제일시', 'DATETIME', ''],
    ]),
    table('reviews', '리뷰', 'reviews', 40, 330, [
      ['id', '리뷰번호', 'BIGINT', 'PK AI', '', '', 'd_id'],
      ['product_id', '상품번호', 'BIGINT', 'NN', '', '', 'd_id'],
      ['user_id', '회원번호', 'BIGINT', 'NN', '', '', 'd_id'],
      ['rating', '평점', 'INT', 'NN', '5', '1~5'],
      ['body', '내용', 'TEXT', ''],
    ]),
    table('products', '상품', 'products', 440, 600, [
      ['id', '상품번호', 'BIGINT', 'PK AI', '', '', 'd_id'],
      ['category_id', '카테고리번호', 'BIGINT', 'NN', '', '', 'd_id'],
      ['name', '상품명', 'VARCHAR(200)', 'NN'],
      ['price', '판매가', 'DECIMAL(10,2)', 'NN', '0', '', 'd_money'],
      ['stock', '재고', 'INT', 'NN', '0'],
    ]),
    table('order_items', '주문상품', 'order_items', 840, 600, [
      ['order_id', '주문번호', 'BIGINT', 'PK', '', '', 'd_id'],
      ['product_id', '상품번호', 'BIGINT', 'PK', '', '', 'd_id'],
      ['quantity', '수량', 'INT', 'NN', '1'],
      ['unit_price', '단가', 'DECIMAL(10,2)', 'NN', '', '주문 당시 가격', 'd_money'],
    ], 'default', '주문에 담긴 상품'),
    table('categories', '카테고리', 'categories', 40, 600, [
      ['id', '카테고리번호', 'BIGINT', 'PK AI', '', '', 'd_id'],
      ['parent_id', '상위카테고리', 'BIGINT', ''],
      ['name', '카테고리명', 'VARCHAR(100)', 'NN UQ', '', '', 'd_name'],
    ]),
    table('addresses', '배송지', 'addresses', 40, 60, [
      ['id', '배송지번호', 'BIGINT', 'PK AI', '', '', 'd_id'],
      ['user_id', '회원번호', 'BIGINT', 'NN', '', '', 'd_id'],
      ['zipcode', '우편번호', 'VARCHAR(10)', 'NN'],
      ['address', '주소', 'VARCHAR(255)', 'NN'],
      ['is_default', '기본배송지', 'BOOLEAN', 'NN', 'FALSE'],
    ]),
    table('carts', '장바구니', 'carts', 840, 60, [
      ['user_id', '회원번호', 'BIGINT', 'PK', '', '', 'd_id'],
      ['product_id', '상품번호', 'BIGINT', 'PK', '', '', 'd_id'],
      ['quantity', '수량', 'INT', 'NN', '1'],
      ['added_at', '담은일시', 'DATETIME', 'NN', 'CURRENT_TIMESTAMP', '', 'd_created'],
    ]),
  ];
  const relations = [
    rel('r1', 'users', 'orders', 'z-n', false, [['id', 'user_id']]),
    rel('r2', 'orders', 'payments', 'z-1', false, [['id', 'order_id']]),
    rel('r3', 'users', 'reviews', 'z-n', false, [['id', 'user_id']]),
    rel('r4', 'products', 'reviews', 'z-n', false, [['id', 'product_id']]),
    rel('r5', 'orders', 'order_items', 'o-n', true, [['id', 'order_id']]),
    rel('r6', 'products', 'order_items', 'z-n', true, [['id', 'product_id']]),
    rel('r7', 'categories', 'products', 'z-n', false, [['id', 'category_id']]),
    rel('r8', 'users', 'addresses', 'z-n', false, [['id', 'user_id']]),
    rel('r9', 'users', 'carts', 'z-n', true, [['id', 'user_id']]),
    rel('r10', 'products', 'carts', 'z-n', true, [['id', 'product_id']]),
  ];
  return {
    id: 'A2soSyPB2aE2CwXWR',
    name: 'Online Shop',
    description: '쇼핑몰 예시 ERD',
    view: 'both',
    tables, relations,
    memos: [
      { id: 'm1', x: 1240, y: 60, w: 220, h: 120, color: 'yellow', text: '주문 상태 흐름\nREADY → PAID → SHIPPED → DONE\n(언제든 CANCEL 가능)' },
    ],
    domains: [
      { id: 'd_id', name: 'ID', type: 'BIGINT', def: '', comment: '식별자' },
      { id: 'd_name', name: 'NAME', type: 'VARCHAR(100)', def: '', comment: '이름' },
      { id: 'd_money', name: 'MONEY', type: 'DECIMAL(10,2)', def: '0', comment: '금액' },
      { id: 'd_status', name: 'STATUS', type: 'VARCHAR(20)', def: '', comment: '상태 코드' },
      { id: 'd_created', name: 'CREATED_AT', type: 'DATETIME', def: 'CURRENT_TIMESTAMP', comment: '생성 일시' },
    ],
  };
}

function community() {
  const g = 'green';
  const tables = [
    table('login_history', '로그인기록', 'login_history', 200, 120, [
      ['id', '번호', 'bigint(20)', 'PK'],
      ['member_id', '회원번호', 'bigint(20)', 'NN'],
      ['version', '버전', 'bigint(20)', 'NN'],
      ['date_created', '생성일', 'datetime', 'NN'],
      ['remote_addr', '접속IP', 'varchar(255)', ''],
    ], g),
    table('social_account', '소셜계정', 'social_account', 200, 330, [
      ['id', '번호', 'bigint(20)', 'PK'],
      ['member_id', '회원번호', 'bigint(20)', 'NN'],
      ['version', '버전', 'bigint(20)', 'NN'],
      ['access_token', '토큰', 'varchar(255)', 'NN'],
      ['provider', '제공자', 'varchar(255)', 'NN'],
    ], g),
    table('admin_user', '관리자', 'admin_user', 200, 550, [
      ['id', '번호', 'bigint(20)', 'PK'],
      ['member_id', '회원번호', 'bigint(20)', 'NN'],
      ['version', '버전', 'bigint(20)', 'NN'],
    ], g),
    table('email_verify', '이메일인증', 'email_verify', 200, 730, [
      ['id', '번호', 'bigint(20)', 'PK'],
      ['member_id', '회원번호', 'bigint(20)', 'NN'],
      ['version', '버전', 'bigint(20)', 'NN'],
      ['email', '이메일', 'varchar(255)', 'NN'],
      ['token', '인증키', 'varchar(255)', 'NN'],
    ]),
    table('member', '회원', 'member', 580, 120, [
      ['id', '번호', 'bigint(20)', 'PK'],
      ['avatar_id', '아바타번호', 'bigint(20)', 'NN'],
      ['person_id', '개인정보번호', 'bigint(20)', 'NN'],
      ['version', '버전', 'bigint(20)', 'NN'],
      ['account_expired', '계정만료', 'bit(1)', 'NN'],
      ['account_locked', '계정잠김', 'bit(1)', 'NN'],
      ['create_ip', '가입IP', 'varchar(255)', ''],
      ['date_created', '가입일', 'datetime', 'NN'],
      ['date_withdraw', '탈퇴일', 'datetime', ''],
      ['enabled', '사용여부', 'bit(1)', 'NN'],
      ['last_password_changed', '비밀번호변경일', 'datetime', 'NN'],
      ['last_update_ip', '최근수정IP', 'varchar(255)', ''],
      ['last_updated', '최근수정일', 'datetime', 'NN'],
      ['password', '비밀번호', 'varchar(255)', 'NN'],
      ['password_expired', '비밀번호만료', 'bit(1)', 'NN'],
      ['username', '아이디', 'varchar(15)', 'NN UQ'],
      ['withdraw', '탈퇴여부', 'bit(1)', 'NN'],
    ], g),
    table('member_role', '회원권한', 'member_role', 610, 580, [
      ['member_id', '회원번호', 'bigint(20)', 'PK'],
      ['role_id', '권한번호', 'bigint(20)', 'PK'],
    ], g),
    table('role', '권한', 'role', 600, 740, [
      ['id', '번호', 'bigint(20)', 'PK'],
      ['version', '버전', 'bigint(20)', 'NN'],
      ['authority', '권한명', 'varchar(255)', 'NN UQ'],
    ]),
    table('avatar', '아바타', 'avatar', 1080, 120, [
      ['id', '번호', 'bigint(20)', 'PK'],
      ['nickname', '닉네임', 'varchar(20)', 'NN'],
      ['picture', '사진', 'varchar(255)', 'NN'],
      ['activity_point', '활동점수', 'int(11)', 'NN', '0'],
    ], 'blue'),
    table('person', '개인정보', 'person', 1080, 330, [
      ['id', '번호', 'bigint(20)', 'PK'],
      ['full_name', '실명', 'varchar(50)', 'NN'],
      ['email', '이메일', 'varchar(255)', 'NN UQ'],
      ['dm_allowed', '메일수신', 'bit(1)', 'NN'],
    ], 'blue'),
    table('article', '게시글', 'article', 1480, 120, [
      ['id', '번호', 'bigint(20)', 'PK'],
      ['author_id', '작성자', 'bigint(20)', 'NN'],
      ['title', '제목', 'varchar(255)', 'NN'],
      ['view_count', '조회수', 'int(11)', 'NN', '0'],
      ['date_created', '작성일', 'datetime', 'NN'],
    ], 'yellow'),
    table('comment', '댓글', 'comment', 1480, 360, [
      ['id', '번호', 'bigint(20)', 'PK'],
      ['article_id', '게시글번호', 'bigint(20)', 'NN'],
      ['author_id', '작성자', 'bigint(20)', 'NN'],
      ['text', '내용', 'longtext', 'NN'],
    ], 'yellow'),
  ];
  const relations = [
    rel('c1', 'member', 'login_history', 'z-n', false, [['id', 'member_id']]),
    rel('c2', 'member', 'social_account', 'z-n', false, [['id', 'member_id']]),
    rel('c3', 'member', 'admin_user', 'z-n', false, [['id', 'member_id']]),
    rel('c4', 'member', 'email_verify', 'z-n', false, [['id', 'member_id']]),
    rel('c5', 'member', 'member_role', 'z-n', true, [['id', 'member_id']]),
    rel('c6', 'role', 'member_role', 'z-n', true, [['id', 'role_id']]),
    rel('c7', 'avatar', 'member', 'z-1', false, [['id', 'avatar_id']]),
    rel('c8', 'person', 'member', 'z-1', false, [['id', 'person_id']]),
    rel('c9', 'avatar', 'article', 'z-n', false, [['id', 'author_id']]),
    rel('c10', 'article', 'comment', 'z-n', false, [['id', 'article_id']]),
    rel('c11', 'avatar', 'comment', 'z-n', false, [['id', 'author_id']]),
  ];
  return {
    id: 'PK2Ae7d4asTRqHpHx', name: 'Community', description: 'community board erd', view: 'physical',
    tables, relations, memos: [], domains: [],
  };
}

function small(id, name, description, defs, rels, view = 'physical', color = 'default') {
  let x = 40, y = 40, col = 0;
  const tables = defs.map(([tid, logical, cols], i) => {
    const t = table(tid, logical, tid, x, y, cols, Array.isArray(color) ? color[i % color.length] : color);
    col++;
    if (col === 3) { col = 0; x = 40; y += 260; } else { x += 330; }
    return t;
  });
  return { id, name, description, view, tables, memos: [], domains: [],
    relations: rels.map(([f, t, pc, cc, card = 'z-n', ident = false], i) => rel(`${id}r${i}`, f, t, card, ident, [[pc, cc]])) };
}

const SAMPLE_FACTORIES = {
  A2soSyPB2aE2CwXWR: shop,
  PK2Ae7d4asTRqHpHx: community,
  blogSample0000001: () => small('blogSample0000001', 'Blog', 'simple blog', [
    ['author', '작성자', [['id', '번호', 'BIGINT', 'PK AI'], ['name', '이름', 'VARCHAR(50)', 'NN'], ['email', '이메일', 'VARCHAR(255)', 'NN UQ']]],
    ['post', '글', [['id', '번호', 'BIGINT', 'PK AI'], ['author_id', '작성자', 'BIGINT', 'NN'], ['title', '제목', 'VARCHAR(200)', 'NN'], ['body', '본문', 'TEXT', '']]],
    ['tag', '태그', [['id', '번호', 'BIGINT', 'PK AI'], ['name', '이름', 'VARCHAR(40)', 'NN UQ']]],
    ['post_tag', '글태그', [['post_id', '글번호', 'BIGINT', 'PK'], ['tag_id', '태그번호', 'BIGINT', 'PK']]],
  ], [['author', 'post', 'id', 'author_id'], ['post', 'post_tag', 'id', 'post_id', 'z-n', true], ['tag', 'post_tag', 'id', 'tag_id', 'z-n', true]], 'physical', 'purple'),
  hotelSample000001: () => small('hotelSample000001', 'Hotel booking', 'rooms and bookings', [
    ['hotel', '호텔', [['id', '번호', 'BIGINT', 'PK AI'], ['name', '이름', 'VARCHAR(100)', 'NN'], ['city', '도시', 'VARCHAR(50)', 'NN']]],
    ['room', '객실', [['id', '번호', 'BIGINT', 'PK AI'], ['hotel_id', '호텔번호', 'BIGINT', 'NN'], ['room_no', '호수', 'VARCHAR(10)', 'NN'], ['price', '요금', 'DECIMAL(10,2)', 'NN']]],
    ['guest', '투숙객', [['id', '번호', 'BIGINT', 'PK AI'], ['name', '이름', 'VARCHAR(50)', 'NN'], ['phone', '전화', 'VARCHAR(20)', '']]],
    ['booking', '예약', [['id', '번호', 'BIGINT', 'PK AI'], ['room_id', '객실번호', 'BIGINT', 'NN'], ['guest_id', '투숙객번호', 'BIGINT', 'NN'], ['check_in', '입실일', 'DATE', 'NN'], ['check_out', '퇴실일', 'DATE', 'NN']]],
  ], [['hotel', 'room', 'id', 'hotel_id', 'o-n'], ['room', 'booking', 'id', 'room_id'], ['guest', 'booking', 'id', 'guest_id']], 'physical', 'blue'),
  schoolSample00001: () => small('schoolSample00001', 'School', 'students and courses', [
    ['student', '학생', [['id', '학번', 'BIGINT', 'PK'], ['name', '이름', 'VARCHAR(50)', 'NN'], ['grade', '학년', 'INT', 'NN']]],
    ['course', '과목', [['id', '과목번호', 'BIGINT', 'PK'], ['title', '과목명', 'VARCHAR(100)', 'NN'], ['credit', '학점', 'INT', 'NN']]],
    ['enrollment', '수강', [['student_id', '학번', 'BIGINT', 'PK'], ['course_id', '과목번호', 'BIGINT', 'PK'], ['score', '점수', 'INT', '']]],
  ], [['student', 'enrollment', 'id', 'student_id', 'z-n', true], ['course', 'enrollment', 'id', 'course_id', 'z-n', true]], 'physical', 'green'),
  librarySample0001: () => small('librarySample0001', 'Book library', 'books and loans', [
    ['book', '도서', [['id', '번호', 'BIGINT', 'PK AI'], ['isbn', 'ISBN', 'VARCHAR(13)', 'NN UQ'], ['title', '제목', 'VARCHAR(200)', 'NN']]],
    ['member', '회원', [['id', '번호', 'BIGINT', 'PK AI'], ['name', '이름', 'VARCHAR(50)', 'NN']]],
    ['loan', '대출', [['id', '번호', 'BIGINT', 'PK AI'], ['book_id', '도서번호', 'BIGINT', 'NN'], ['member_id', '회원번호', 'BIGINT', 'NN'], ['due_date', '반납예정일', 'DATE', 'NN']]],
  ], [['book', 'loan', 'id', 'book_id'], ['member', 'loan', 'id', 'member_id']], 'physical', 'red'),
  deliverySample001: () => small('deliverySample001', 'Food delivery', 'stores, menus and orders', [
    ['store', '가게', [['id', '번호', 'BIGINT', 'PK AI'], ['name', '상호', 'VARCHAR(100)', 'NN'], ['min_order', '최소주문', 'INT', 'NN', '0']]],
    ['menu', '메뉴', [['id', '번호', 'BIGINT', 'PK AI'], ['store_id', '가게번호', 'BIGINT', 'NN'], ['name', '메뉴명', 'VARCHAR(100)', 'NN'], ['price', '가격', 'INT', 'NN']]],
    ['rider', '배달원', [['id', '번호', 'BIGINT', 'PK AI'], ['name', '이름', 'VARCHAR(50)', 'NN']]],
    ['delivery', '배달', [['id', '번호', 'BIGINT', 'PK AI'], ['store_id', '가게번호', 'BIGINT', 'NN'], ['rider_id', '배달원번호', 'BIGINT', ''], ['status', '상태', 'VARCHAR(20)', 'NN']]],
  ], [['store', 'menu', 'id', 'store_id', 'o-n'], ['store', 'delivery', 'id', 'store_id'], ['rider', 'delivery', 'id', 'rider_id']], 'physical', 'yellow'),
  cinemaSample00001: () => small('cinemaSample00001', 'Movie theater', 'movies, screenings and tickets', [
    ['movie', '영화', [['id', '번호', 'BIGINT', 'PK AI'], ['title', '제목', 'VARCHAR(200)', 'NN'], ['runtime', '상영시간', 'INT', 'NN']]],
    ['screen', '상영관', [['id', '번호', 'BIGINT', 'PK AI'], ['name', '이름', 'VARCHAR(20)', 'NN'], ['seats', '좌석수', 'INT', 'NN']]],
    ['showing', '상영', [['id', '번호', 'BIGINT', 'PK AI'], ['movie_id', '영화번호', 'BIGINT', 'NN'], ['screen_id', '상영관번호', 'BIGINT', 'NN'], ['starts_at', '시작', 'DATETIME', 'NN']]],
    ['ticket', '예매', [['id', '번호', 'BIGINT', 'PK AI'], ['showing_id', '상영번호', 'BIGINT', 'NN'], ['seat_no', '좌석', 'VARCHAR(5)', 'NN']]],
  ], [['movie', 'showing', 'id', 'movie_id'], ['screen', 'showing', 'id', 'screen_id'], ['showing', 'ticket', 'id', 'showing_id']], 'physical', ['purple', 'blue', 'default', 'green']),
  hospitalSample001: () => small('hospitalSample001', 'Clinic', 'patients and appointments', [
    ['patient', '환자', [['id', '번호', 'BIGINT', 'PK AI'], ['name', '이름', 'VARCHAR(50)', 'NN'], ['birth', '생년월일', 'DATE', 'NN']]],
    ['doctor', '의사', [['id', '번호', 'BIGINT', 'PK AI'], ['name', '이름', 'VARCHAR(50)', 'NN'], ['dept', '진료과', 'VARCHAR(30)', 'NN']]],
    ['appointment', '예약', [['id', '번호', 'BIGINT', 'PK AI'], ['patient_id', '환자번호', 'BIGINT', 'NN'], ['doctor_id', '의사번호', 'BIGINT', 'NN'], ['at', '일시', 'DATETIME', 'NN']]],
  ], [['patient', 'appointment', 'id', 'patient_id'], ['doctor', 'appointment', 'id', 'doctor_id']], 'physical', 'blue'),
  stockSample000001: () => small('stockSample000001', 'Inventory', 'warehouses and stock', [
    ['warehouse', '창고', [['id', '번호', 'BIGINT', 'PK AI'], ['name', '이름', 'VARCHAR(50)', 'NN']]],
    ['item', '품목', [['id', '번호', 'BIGINT', 'PK AI'], ['sku', 'SKU', 'VARCHAR(30)', 'NN UQ'], ['name', '품명', 'VARCHAR(100)', 'NN']]],
    ['stock', '재고', [['warehouse_id', '창고번호', 'BIGINT', 'PK'], ['item_id', '품목번호', 'BIGINT', 'PK'], ['qty', '수량', 'INT', 'NN', '0']]],
  ], [['warehouse', 'stock', 'id', 'warehouse_id', 'z-n', true], ['item', 'stock', 'id', 'item_id', 'z-n', true]], 'physical', 'default'),
  chatSample0000001: () => small('chatSample0000001', 'Chat app', 'rooms and messages', [
    ['account', '계정', [['id', '번호', 'BIGINT', 'PK AI'], ['nickname', '닉네임', 'VARCHAR(30)', 'NN UQ']]],
    ['room', '채팅방', [['id', '번호', 'BIGINT', 'PK AI'], ['title', '방제목', 'VARCHAR(100)', 'NN']]],
    ['message', '메시지', [['id', '번호', 'BIGINT', 'PK AI'], ['room_id', '방번호', 'BIGINT', 'NN'], ['account_id', '작성자', 'BIGINT', 'NN'], ['body', '내용', 'TEXT', 'NN']]],
  ], [['room', 'message', 'id', 'room_id'], ['account', 'message', 'id', 'account_id']], 'physical', 'green'),
  surveySample00001: () => small('surveySample00001', 'Survey', 'questions and answers', [
    ['survey', '설문', [['id', '번호', 'BIGINT', 'PK AI'], ['title', '제목', 'VARCHAR(200)', 'NN']]],
    ['question', '문항', [['id', '번호', 'BIGINT', 'PK AI'], ['survey_id', '설문번호', 'BIGINT', 'NN'], ['text', '질문', 'VARCHAR(500)', 'NN']]],
    ['answer', '응답', [['id', '번호', 'BIGINT', 'PK AI'], ['question_id', '문항번호', 'BIGINT', 'NN'], ['value', '값', 'VARCHAR(500)', '']]],
  ], [['survey', 'question', 'id', 'survey_id', 'o-n'], ['question', 'answer', 'id', 'question_id']], 'physical', 'red'),
};

export const SAMPLE_LIST = [
  { id: 'A2soSyPB2aE2CwXWR', title: 'Online Shop', tags: ['shop', 'mysql', '쇼핑몰'], views: '12k', locked: false },
  { id: 'PK2Ae7d4asTRqHpHx', title: 'Community', tags: ['community', 'board', '커뮤니티'], views: '9.4k', locked: false },
  { id: 'blogSample0000001', title: 'Blog', tags: ['blog', 'tags'], views: '7.1k', locked: true },
  { id: 'hotelSample000001', title: 'Hotel booking', tags: ['hotel', 'booking'], views: '5.2k', locked: false },
  { id: 'schoolSample00001', title: 'School', tags: ['school', '수강신청'], views: '4.8k', locked: true },
  { id: 'librarySample0001', title: 'Book library', tags: ['library', 'loan'], views: '3.9k', locked: false },
  { id: 'deliverySample001', title: 'Food delivery', tags: ['delivery', '배달'], views: '3.1k', locked: false },
  { id: 'cinemaSample00001', title: 'Movie theater', tags: ['cinema', '예매'], views: '2.8k', locked: true },
  { id: 'hospitalSample001', title: 'Clinic', tags: ['hospital', 'booking'], views: '2.2k', locked: false },
  { id: 'stockSample000001', title: 'Inventory', tags: ['stock', 'warehouse'], views: '1.9k', locked: false },
  { id: 'chatSample0000001', title: 'Chat app', tags: ['chat'], views: '1.4k', locked: true },
  { id: 'surveySample00001', title: 'Survey', tags: ['survey', '설문'], views: '1.1k', locked: false },
];

export function getSample(id) {
  const f = SAMPLE_FACTORIES[id];
  if (!f) return null;
  // tables now show a NULL / NOT NULL column too, so spread the layout out a little
  const d = f();
  for (const t of d.tables || []) t.x = Math.round(t.x * 1.3);
  for (const m of d.memos || []) m.x = Math.round(m.x * 1.3);
  return d;
}

// reusable types every new ERD starts with (they can be edited or deleted in the domain dialog)
export const DEFAULT_DOMAINS = [
  { id: 'dd_id', name: 'ID', type: 'BIGINT', def: '', comment: '식별자 (기본키)' },
  { id: 'dd_yn', name: 'YN', type: 'CHAR(1)', def: "'N'", comment: '여부 (Y/N)' },
  { id: 'dd_code', name: 'CODE', type: 'VARCHAR(20)', def: '', comment: '코드 값' },
  { id: 'dd_name', name: 'NAME', type: 'VARCHAR(50)', def: '', comment: '이름' },
  { id: 'dd_title', name: 'TITLE', type: 'VARCHAR(100)', def: '', comment: '제목·짧은 설명' },
  { id: 'dd_email', name: 'EMAIL', type: 'VARCHAR(255)', def: '', comment: '이메일 주소' },
  { id: 'dd_text', name: 'CONTENT', type: 'TEXT', def: '', comment: '긴 글' },
  { id: 'dd_money', name: 'MONEY', type: 'DECIMAL(10,2)', def: '0', comment: '금액' },
  { id: 'dd_count', name: 'COUNT', type: 'INT', def: '0', comment: '개수·수량' },
  { id: 'dd_date', name: 'DATE', type: 'DATE', def: '', comment: '날짜' },
  { id: 'dd_created', name: 'CREATED_AT', type: 'DATETIME', def: 'CURRENT_TIMESTAMP', comment: '등록 일시' },
];
export const defaultDomains = () => DEFAULT_DOMAINS.map((d) => ({ ...d }));

export function blankDiagram(id) {
  return { id, name: '제목 없음', description: '', view: 'both', tables: [], relations: [], memos: [], domains: defaultDomains() };
}
