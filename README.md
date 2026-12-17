# AI 발표 청중 시뮬레이터

발표 대본을 넣으면 AI가 까다로운 청중이 되어 질문을 던지는 발표 연습 도구입니다.

**바로 써 보기:** https://project-sw-mu.vercel.app

![AI 발표 청중 시뮬레이터 화면](docs/preview.webp)

## 기능

- 교수, 투자자, 대학생 중 청중을 고르면 관점에 맞는 질문 생성
- 내 답변의 약한 부분을 파고드는 꼬리 질문
- 질문마다 모범답안 보기
- 연습이 끝나면 강점, 개선점, 10점 만점 점수로 피드백
- 대화 기록을 txt 파일로 내려받기

## 기술

- Next.js 16, React 19, TypeScript, Tailwind CSS 4
- Gemini API (`gemini-3.1-flash-lite`), JSON 스키마로 응답 형식 고정
- Google Apps Script와 구글 시트 (연습 기록 저장)

## 실행

```bash
npm install
npm run dev
```

http://localhost:3000 에서 열립니다.

환경 변수는 `.env.local`에 넣습니다.

| 이름 | 용도 |
|---|---|
| `GEMINI_API_KEY` | Gemini API 키 |
| `GOOGLE_SHEETS_WEBAPP_URL` | 연습 기록을 저장하는 Apps Script 웹 앱 주소 |
