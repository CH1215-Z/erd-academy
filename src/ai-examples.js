// What a student can ask the AI once it is connected (MCP), grouped; shown on the home page
// and in the editor's AI dialog. name is the ERD the examples talk about.
export function aiExamples(name) {
  const n = name ? `"${name}" ERD` : '내 쇼핑몰 ERD';
  return [
    ['읽고 만들기', [
      `${n}를 읽고 테이블과 관계를 설명해 줘`,
      `${n}에 배송 테이블을 만들고 주문 테이블과 1:N으로 연결해 줘`,
      `${n}의 회원 테이블에서 created_at 컬럼을 맨 아래로 옮겨 줘`,
    ]],
    ['점검과 되돌리기', [
      `${n}를 점검하고 고칠 점을 알려 줘`,
      '방금 AI가 바꾼 거 되돌려 줘',
      `${n}의 지금 상태를 "중간 발표" 스냅샷으로 저장해 줘`,
    ]],
    ['제약조건과 SQL 검사', [
      `${n}의 Y/N 컬럼에 CHECK를 걸고, 주차 칸은 (구역, 번호)로 UNIQUE를 만들어 줘`,
      `${n}의 외래키 중 인덱스가 없는 곳에 인덱스를 추가해 줘`,
      `${n}를 Oracle SQL로 내보내기 전에 실행되는지 검사해 줘`,
    ]],
    ['색·위치·메모', [
      `${n}에서 회원 관련 테이블은 파랑, 주문 관련은 초록으로 칠해 줘`,
      `${n} 화면을 보고 겹치거나 얽힌 곳을 정리해 줘`,
      `${n}의 2번 메모를 "결제 후 배송 시작"으로 고쳐 줘`,
    ]],
    ['함께 쓰기', [
      `${n}의 댓글을 읽고 고칠 수 있는 건 고친 뒤 해결 표시해 줘`,
      `${n}에서 어제부터 바뀐 내용을 정리해 줘`,
      `${n}를 우리 조 ERD로 복사해 줘`,
    ]],
    ['도메인과 내보내기', [
      `${n}에 "이름" 도메인을 VARCHAR(50)으로 만들고 이름 컬럼들에 적용해 줘`,
      `${n}를 MongoDB $jsonSchema와 Mongoose 모델로 내보내 줘`,
      `${n}의 설명과 태그를 내용에 맞게 정리해 줘`,
    ]],
  ];
}
