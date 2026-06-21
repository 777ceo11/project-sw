"use client";

import React, { useState, useEffect } from "react";
import { GEMINI_MODEL_NAME } from "../lib/constants";

type PersonaType = "professor" | "investor" | "student";

interface QAItem {
  question: string;
  answer: string;
}

interface FeedbackResult {
  strengths: string;
  improvements: string;
  score: number;
}

export default function Home() {
  // React State variables
  const [sessionId, setSessionId] = useState("");
  const [presentationText, setPresentationText] = useState("");
  const [selectedPersona, setSelectedPersona] = useState<PersonaType | null>(null);
  const [qaHistory, setQaHistory] = useState<QAItem[]>([]);
  const [followUpCount, setFollowUpCount] = useState(0);
  const [currentAnswer, setCurrentAnswer] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isRoundEnded, setIsRoundEnded] = useState(false);
  const [allSessionLogs, setAllSessionLogs] = useState<string>("");
  const [sheetSaveStatus, setSheetSaveStatus] = useState<"idle" | "saving" | "success" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryAction, setRetryAction] = useState<(() => void) | null>(null);
  const [isGeneratingTitle, setIsGeneratingTitle] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  // sampleAnswerCache: { [questionIndex]: sampleAnswer string }
  const [sampleAnswerCache, setSampleAnswerCache] = useState<Record<number, string>>({});
  // sampleAnswerLoading: which question index is currently fetching
  const [sampleAnswerLoading, setSampleAnswerLoading] = useState<number | null>(null);
  // sampleAnswerVisible: which question index panels are expanded
  const [sampleAnswerVisible, setSampleAnswerVisible] = useState<Record<number, boolean>>({});
  // AI feedback result for the current round
  const [feedbackResult, setFeedbackResult] = useState<FeedbackResult | null>(null);
  const [isFeedbackLoading, setIsFeedbackLoading] = useState(false);

  const maxTextLength = 10000;
  const isTextEmpty = presentationText.trim() === "";

  // Initialize a unique session ID on client mount
  useEffect(() => {
    setSessionId("session_" + Math.random().toString(36).substring(2, 11) + "_" + Date.now());
  }, []);

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    if (val.length <= maxTextLength) {
      setPresentationText(val);
    }
  };

  // Helper to get persona display name
  const getPersonaLabel = (type: PersonaType) => {
    switch (type) {
      case "professor":
        return "깐깐한 교수님";
      case "investor":
        return "날카로운 투자자";
      case "student":
        return "까다로운 대학생";
    }
  };

  // Initialize rehearsal session and fetch the first question
  const startRehearsal = async (persona: PersonaType) => {
    if (isTextEmpty || isLoading) return;
    
    setIsLoading(true);
    setErrorMsg(null);
    setRetryAction(null);
    setSelectedPersona(persona);
    setQaHistory([]);
    setFollowUpCount(0);
    setCurrentAnswer("");
    setIsRoundEnded(false);
    setSheetSaveStatus("idle");

    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          presentationText,
          persona,
          conversationHistory: [],
        }),
      });

      if (!response.ok) {
        throw new Error("질문을 받아오는 데 실패했습니다. 서버 상태를 확인해 주세요.");
      }

      const data = await response.json();
      if (!data.question) {
        throw new Error("올바른 응답 데이터를 받지 못했습니다.");
      }
      setQaHistory([{ question: data.question, answer: "" }]);
    } catch (error: any) {
      console.error(error);
      setErrorMsg(error.message || "질문을 불러오는 중 오류가 발생했습니다.");
      setRetryAction(() => () => startRehearsal(persona));
    } finally {
      setIsLoading(false);
    }
  };

  // Helper to build api-compatible history
  const buildApiHistory = (history: QAItem[]) => {
    const apiHistory: { role: "persona" | "user"; text: string }[] = [];
    history.forEach((item) => {
      apiHistory.push({ role: "persona", text: item.question });
      if (item.answer) {
        apiHistory.push({ role: "user", text: item.answer });
      }
    });
    return apiHistory;
  };

  // Submit user's answer and get follow-up question
  const submitAnswer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPersona || currentAnswer.trim() === "" || isLoading || isRoundEnded) return;

    setErrorMsg(null);
    setRetryAction(null);

    // Update the last QAItem in history with the user's answer
    const updatedHistory = [...qaHistory];
    if (updatedHistory.length > 0) {
      updatedHistory[updatedHistory.length - 1].answer = currentAnswer;
    }
    setQaHistory(updatedHistory);
    const submittedAnswerVal = currentAnswer;
    setCurrentAnswer("");

    // If follow-up count is already at 3, we end the round immediately after this answer
    if (followUpCount >= 3) {
      endRound(updatedHistory);
      return;
    }

    await fetchFollowUp(updatedHistory);
  };

  // Fetch follow up API request
  const fetchFollowUp = async (historyState: QAItem[]) => {
    setIsLoading(true);
    setErrorMsg(null);

    try {
      const apiHistory = buildApiHistory(historyState);
      
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          presentationText,
          persona: selectedPersona,
          conversationHistory: apiHistory,
        }),
      });

      if (!response.ok) {
        throw new Error("다음 질문을 받아오는 데 실패했습니다. 서버 상태를 확인해 주세요.");
      }

      const data = await response.json();
      if (!data.question) {
        throw new Error("올바른 응답 데이터를 받지 못했습니다.");
      }
      
      // Add the next question to history
      setQaHistory((prev) => [...prev, { question: data.question, answer: "" }]);
      setFollowUpCount((prev) => prev + 1);
    } catch (error: any) {
      console.error(error);
      setErrorMsg(error.message || "다음 질문을 불러오는 중 오류가 발생했습니다.");
      setRetryAction(() => () => fetchFollowUp(historyState));
    } finally {
      setIsLoading(false);
    }
  };

  // End the round: fetch AI feedback, save logs, update state, push to Google Sheets
  const endRound = async (finalHistory: QAItem[]) => {
    setIsRoundEnded(true);

    // --- 1) Fetch AI Feedback ---
    setIsFeedbackLoading(true);
    let feedback: FeedbackResult | null = null;
    try {
      const fbRes = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ persona: selectedPersona, qaHistory: finalHistory }),
      });
      if (fbRes.ok) {
        const fbData = await fbRes.json();
        feedback = { strengths: fbData.strengths, improvements: fbData.improvements, score: fbData.score };
        setFeedbackResult(feedback);
      }
    } catch (e) {
      console.error("Feedback fetch failed:", e);
    } finally {
      setIsFeedbackLoading(false);
    }

    // --- 2) Format logs for local text download (including feedback) ---
    let roundLog = `=== ${getPersonaLabel(selectedPersona!)} ===\n`;
    finalHistory.forEach((item, index) => {
      roundLog += `Q${index + 1}: ${item.question}\n`;
      roundLog += `A${index + 1}: ${item.answer || "(답변 없음)"}\n\n`;
    });
    if (feedback) {
      roundLog += `AI 피드백: 강점 - ${feedback.strengths}, 개선점 - ${feedback.improvements}, 점수 - ${feedback.score}/10\n`;
    }
    setAllSessionLogs((prev) => prev + roundLog + "\n");

    // --- 3) Send to Google Sheets (Q&A rows + feedback summary row) ---
    setSheetSaveStatus("saving");
    const mappedHistory = finalHistory.map((item, index) => ({
      turn: index + 1,
      question: item.question,
      answer: item.answer || "",
    }));
    // Append feedback as a summary row if available
    if (feedback) {
      mappedHistory.push({
        turn: "summary" as unknown as number,
        question: "AI 피드백",
        answer: `강점: ${feedback.strengths} / 개선점: ${feedback.improvements} / 점수: ${feedback.score}/10`,
      });
    }

    try {
      console.log("Saving Q&A history to Google Sheets...", { sessionId, persona: selectedPersona, qaHistory: mappedHistory });
      const response = await fetch("/api/save-to-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, persona: selectedPersona, qaHistory: mappedHistory }),
      });

      if (!response.ok) {
        throw new Error(`Google Sheets proxy failed with status ${response.status}`);
      }

      const data = await response.json();
      if (data.success) {
        console.log("Successfully saved Q&A session to Google Sheets.");
        setSheetSaveStatus("success");
      } else {
        throw new Error(data.error || "Unknown error occurred on proxy sheet save.");
      }
    } catch (error) {
      console.error("Google Sheets Save Failed:", error);
      setSheetSaveStatus("error");
      // Do not block user workflow
    }
  };

  // Continue to another persona (resets current round state)
  const continueWithOtherPersona = () => {
    setSelectedPersona(null);
    setQaHistory([]);
    setFollowUpCount(0);
    setCurrentAnswer("");
    setIsRoundEnded(false);
    setSheetSaveStatus("idle");
    setErrorMsg(null);
    setRetryAction(null);
    setSampleAnswerCache({});
    setSampleAnswerLoading(null);
    setSampleAnswerVisible({});
    setFeedbackResult(null);
    setIsFeedbackLoading(false);
  };

  // Reset/Cancel current session completely
  const resetSession = () => {
    setSelectedPersona(null);
    setQaHistory([]);
    setFollowUpCount(0);
    setCurrentAnswer("");
    setIsRoundEnded(false);
    setSheetSaveStatus("idle");
    setErrorMsg(null);
    setRetryAction(null);
    setSampleAnswerCache({});
    setSampleAnswerLoading(null);
    setSampleAnswerVisible({});
    setFeedbackResult(null);
    setIsFeedbackLoading(false);
  };

  // Fetch sample answer for a question (with cache)
  const fetchSampleAnswer = async (idx: number, question: string) => {
    // Toggle closed if already visible
    if (sampleAnswerVisible[idx]) {
      setSampleAnswerVisible((prev) => ({ ...prev, [idx]: false }));
      return;
    }

    // Show panel (will display cached result immediately if available)
    setSampleAnswerVisible((prev) => ({ ...prev, [idx]: true }));

    // Return cached result without re-fetching
    if (sampleAnswerCache[idx]) return;

    setSampleAnswerLoading(idx);
    try {
      const response = await fetch("/api/sample-answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          presentationText,
          persona: selectedPersona,
          question,
        }),
      });

      if (!response.ok) throw new Error("모범답안 API 오류");

      const data = await response.json();
      if (data.sampleAnswer) {
        setSampleAnswerCache((prev) => ({ ...prev, [idx]: data.sampleAnswer }));
      }
    } catch (error) {
      console.error("Sample answer fetch failed:", error);
      setSampleAnswerCache((prev) => ({ ...prev, [idx]: "(모범답안을 불러오지 못했습니다. 다시 시도해보세요.)" }));
    } finally {
      setSampleAnswerLoading(null);
    }
  };

  // Download logs as .txt file (includes presentation script and all rounds accumulated)
  const downloadLogs = async () => {
    if (!selectedPersona || isGeneratingTitle) return;

    setIsGeneratingTitle(true);
    let titlePrefix = "";

    try {
      const response = await fetch("/api/generate-title", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ presentationText }),
      });

      if (response.ok) {
        const data = await response.json();
        if (data.title) {
          titlePrefix = `제목: ${data.title}\n\n`;
        }
      }
    } catch (error) {
      console.error("Failed to generate title, downloading without title:", error);
    } finally {
      setIsGeneratingTitle(false);
    }

    let logText = titlePrefix;
    logText += allSessionLogs;

    // If the current round is still in progress, also append it to the log
    if (!isRoundEnded && qaHistory.length > 0) {
      let currentRoundStr = `=== ${getPersonaLabel(selectedPersona)} (진행 중) ===\n`;
      qaHistory.forEach((item, index) => {
        currentRoundStr += `Q${index + 1}: ${item.question}\n`;
        currentRoundStr += `A${index + 1}: ${item.answer || "(답변 대기 중)"}\n\n`;
      });
      logText += currentRoundStr;
    }

    // Format current date and time (YYYYMMDD_HHMMSS)
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const formattedDateTime = 
      now.getFullYear() +
      pad(now.getMonth() + 1) +
      pad(now.getDate()) +
      "-" +
      pad(now.getHours()) +
      pad(now.getMinutes()) +
      pad(now.getSeconds());

    const blob = new Blob([logText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `presentation-qna-${formattedDateTime}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-canvas text-carbon font-sans flex flex-col items-center py-6 px-4">
      {/* 2001-style Nintendo Desktop Canvas Container */}
      <div className="w-full max-w-[830px] flex flex-col gap-5">
        
        {/* Utility Bar (slim carbon bar — version badge + guide button only) */}
        <header className="bg-carbon bg-halftone border-b-2 border-chromeIndigo px-3 py-2 flex items-center justify-end gap-3 text-white">
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber">
            v1.0 | {GEMINI_MODEL_NAME.toUpperCase()}
          </span>
          <button
            onClick={() => setShowGuideModal(true)}
            className="bg-carbon bg-halftone border-t-2 border-t-white/30 border-b-2 border-b-black border-x border-x-white/10 px-3 py-1 label-btn-uppercase text-[11px] font-bold text-white hover:bg-neutral-800 active:translate-y-[1px]"
          >
            📖 사용 설명서
          </button>
        </header>

        {/* Hero Section (lavender plate, display wordmark, tagline) */}
        <section
          className="border-t-2 border-t-white/60 border-b-2 border-b-chromeIndigo border-x border-x-white/20 py-12 px-6 flex flex-col items-center gap-5 text-center"
          style={{ backgroundColor: "#acace7" }}
        >
          {/* ASK AI logo pill */}
          <div className="bg-white border-4 border-signal rounded-full px-7 py-2 inline-flex items-center justify-center shadow-md">
            <span className="text-signal font-black tracking-tight text-xl italic leading-none">
              ASK AI
            </span>
          </div>

          {/* Display wordmark — box-art style: white text + chromeIndigo outline + carbon hard shadow */}
          <h1
            className="text-white leading-none tracking-tight select-none"
            style={{
              fontFamily: "'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', Arial, sans-serif",
              fontSize: "40px",
              fontWeight: 800,
              WebkitTextStroke: "1.5px #3d4f97",
              textShadow: "4px 4px 0px #21242e",
            }}
          >
            AI 발표 청중 시뮬레이터
          </h1>

          {/* Tagline */}
          <p className="text-carbon font-bold text-sm tracking-wide">
            발표 전, 까다로운 청중 앞에서 미리 연습해보세요
          </p>

          {/* Mascot speech bubble row */}
          <div className="flex items-center gap-3 mt-1">
            <div className="w-10 h-10 bg-carbon border-2 border-white rounded-full flex items-center justify-center text-lg select-none shadow">
              🤖
            </div>
            <div className="bg-white border border-chromeIndigo rounded-lg px-3 py-1.5 shadow-sm text-xs relative">
              <div className="absolute -left-[5px] top-1/2 -translate-y-1/2 w-2.5 h-2.5 bg-white border-b border-l border-chromeIndigo rotate-45"></div>
              <p className="font-semibold text-carbon">
                {isRoundEnded
                  ? "훌륭합니다! 다른 페르소나와 리허설을 계속해보세요."
                  : selectedPersona
                    ? `현재 ${getPersonaLabel(selectedPersona)}와 리허설을 진행 중입니다.`
                    : "발표 대본을 아래에 붙여넣고 질문할 청중 페르소나를 선택해보세요!"}
              </p>
            </div>
          </div>
        </section>

        {/* Main Content Dashboard */}
        <main className="flex flex-col gap-5">
          
          {/* 2) Presentation Text Input Area (Raised metal plate) */}
          <section className="bg-periwinkle border-t-2 border-t-white/50 border-b-2 border-b-chromeIndigo border-x border-x-white/20 p-4 flex flex-col gap-3">
            {/* Section Header Bar */}
            <div className="bg-canvas border border-chromeIndigo/40 px-3 py-1 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-chromeIndigo text-xs">■</span>
                <h2 className="label-btn-uppercase text-xs font-bold text-chromeIndigo">
                  발표자료(대본)를 업로드해주세요
                </h2>
              </div>
              <span className="text-[10px] text-carbon/60 font-bold uppercase">SCRIPT INPUT</span>
            </div>

            {/* Recessed Input Box */}
            <div className="bg-platinum border-t-2 border-t-chromeIndigo border-l-2 border-l-chromeIndigo border-b border-b-white border-r border-r-white p-2">
              <textarea
                className="w-full h-40 bg-white border border-chromeIndigo/35 p-3 text-sm focus:outline-none focus:border-chromeIndigo text-carbon placeholder-carbon/40 font-mono resize-none disabled:opacity-80"
                placeholder="발표 스크립트를 여기에 붙여넣어주세요 (예: 오늘 발표할 주제는 AI 시뮬레이터입니다...)"
                value={presentationText}
                onChange={handleTextChange}
                disabled={selectedPersona !== null}
              />
            </div>
            
            <div className="text-[11px] text-carbon/70 flex justify-between items-center px-1">
              <span>
                {selectedPersona 
                  ? "* 리허설이 시작되어 대본을 수정할 수 없습니다."
                  : "* 붙여넣은 대본의 흐름을 기반으로 꼬리 질문이 생성됩니다."}
              </span>
              <span className="font-bold">
                {presentationText.length.toLocaleString()} / {maxTextLength.toLocaleString()}자
              </span>
            </div>
          </section>

          {/* 3) Persona Selection (Professor, Investor, Picky Student) */}
          <section className="bg-periwinkle border-t-2 border-t-white/50 border-b-2 border-b-chromeIndigo border-x border-x-white/20 p-4 flex flex-col gap-4">
            {/* Section Header Bar */}
            <div className="bg-canvas border border-chromeIndigo/40 px-3 py-1 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-chromeIndigo text-xs">■</span>
                <h2 className="label-btn-uppercase text-xs font-bold text-chromeIndigo">
                  청중 페르소나 선택
                </h2>
              </div>
              {isTextEmpty ? (
                <span className="text-[10px] text-red-600 font-bold bg-white px-2 py-0.5 border border-red-600 animate-pulse">
                  ⚠️ 먼저 발표자료를 입력해주세요
                </span>
              ) : (
                selectedPersona && (
                  <button 
                    onClick={resetSession}
                    disabled={isLoading}
                    className="text-[9px] text-white font-bold bg-red-600 px-2 py-0.5 border border-black hover:bg-red-700 active:translate-y-[1.5px] disabled:opacity-50"
                  >
                    🔄 리셋하고 다른 페르소나 선택
                  </button>
                )
              )}
            </div>

            {/* Persona cards grid */}
            <div className={`grid grid-cols-1 md:grid-cols-3 gap-3 transition-opacity duration-350 ${isTextEmpty ? "opacity-60" : "opacity-100"}`}>
              
              {/* Persona 1: Professor */}
              <button
                disabled={isTextEmpty || isLoading || (selectedPersona !== null && selectedPersona !== "professor")}
                onClick={() => startRehearsal("professor")}
                className={`text-left bg-carbon bg-halftone p-3 transition-all flex flex-col justify-between min-h-[110px] active:translate-y-[1px]
                  ${selectedPersona === "professor" 
                    ? "border-t-2 border-t-black/50 border-l-2 border-l-black/50 border-b border-b-white/50 border-r border-r-white/50 bg-navGold" 
                    : "border-t-2 border-t-white/30 border-b-2 border-b-black border-x border-x-white/10"
                  } 
                  ${(isTextEmpty || isLoading || (selectedPersona !== null && selectedPersona !== "professor")) ? "cursor-not-allowed opacity-40" : "hover:bg-neutral-800"}`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-2xl">👨‍🏫</span>
                  <span className="bg-amber text-carbon text-[9px] font-bold px-1.5 py-0.5 rounded-full uppercase">
                    Academic
                  </span>
                </div>
                <div className="mt-2">
                  <h3 className="label-btn-uppercase text-xs font-bold text-white tracking-wide">
                    깐깐한 교수님
                  </h3>
                  <p className="text-[10px] text-canvas mt-1 leading-normal">
                    이론적 배경과 방법론의 타당성을 집요하게 묻는 학구적 페르소나
                  </p>
                </div>
              </button>

              {/* Persona 2: Investor */}
              <button
                disabled={isTextEmpty || isLoading || (selectedPersona !== null && selectedPersona !== "investor")}
                onClick={() => startRehearsal("investor")}
                className={`text-left bg-carbon bg-halftone p-3 transition-all flex flex-col justify-between min-h-[110px] active:translate-y-[1px]
                  ${selectedPersona === "investor" 
                    ? "border-t-2 border-t-black/50 border-l-2 border-l-black/50 border-b border-b-white/50 border-r border-r-white/50 bg-navGold" 
                    : "border-t-2 border-t-white/30 border-b-2 border-b-black border-x border-x-white/10"
                  } 
                  ${(isTextEmpty || isLoading || (selectedPersona !== null && selectedPersona !== "investor")) ? "cursor-not-allowed opacity-40" : "hover:bg-neutral-800"}`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-2xl">💼</span>
                  <span className="bg-signal text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full uppercase">
                    Business
                  </span>
                </div>
                <div className="mt-2">
                  <h3 className="label-btn-uppercase text-xs font-bold text-white tracking-wide">
                    날카로운 투자자
                  </h3>
                  <p className="text-[10px] text-canvas mt-1 leading-normal">
                    시장성, 수익 모델, 기존 제품 대비 차별성을 파고드는 비즈니스 페르소나
                  </p>
                </div>
              </button>

              {/* Persona 3: Picky Student */}
              <button
                disabled={isTextEmpty || isLoading || (selectedPersona !== null && selectedPersona !== "student")}
                onClick={() => startRehearsal("student")}
                className={`text-left bg-carbon bg-halftone p-3 transition-all flex flex-col justify-between min-h-[110px] active:translate-y-[1px]
                  ${selectedPersona === "student" 
                    ? "border-t-2 border-t-black/50 border-l-2 border-l-black/50 border-b border-b-white/50 border-r border-r-white/50 bg-navGold" 
                    : "border-t-2 border-t-white/30 border-b-2 border-b-black border-x border-x-white/10"
                  } 
                  ${(isTextEmpty || isLoading || (selectedPersona !== null && selectedPersona !== "student")) ? "cursor-not-allowed opacity-40" : "hover:bg-neutral-800"}`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-2xl">🤔</span>
                  <span className="bg-periwinkle text-carbon text-[9px] font-bold px-1.5 py-0.5 rounded-full uppercase">
                    Critical
                  </span>
                </div>
                <div className="mt-2">
                  <h3 className="label-btn-uppercase text-xs font-bold text-white tracking-wide">
                    까다로운 대학생
                  </h3>
                  <p className="text-[10px] text-canvas mt-1 leading-normal">
                    실제 유용성, 사용 경험, 직관적 한계를 거침없이 지적하는 동료 페르소나
                  </p>
                </div>
              </button>

            </div>
          </section>

          {/* 4) Q&A Conversation Area (Raised metal plate) */}
          <section className="bg-periwinkle border-t-2 border-t-white/50 border-b-2 border-b-chromeIndigo border-x border-x-white/20 p-4 flex flex-col gap-3">
            {/* Section Header Bar */}
            <div className="bg-canvas border border-chromeIndigo/40 px-3 py-1 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-chromeIndigo text-xs">■</span>
                <h2 className="label-btn-uppercase text-xs font-bold text-chromeIndigo">
                  리허설 세션 대화기록 {selectedPersona ? `(${getPersonaLabel(selectedPersona)})` : ""}
                </h2>
              </div>
              <span className="text-[10px] text-carbon/60 font-bold uppercase">REHEARSAL SCREEN</span>
            </div>

            {/* Recessed Chat Display Box */}
            <div className="bg-platinum border-t-2 border-t-chromeIndigo border-l-2 border-l-chromeIndigo border-b border-b-white border-r border-r-white p-4 min-h-[280px] max-h-[450px] overflow-y-auto flex flex-col gap-3">
              {qaHistory.length === 0 && !isLoading && !errorMsg ? (
                <div className="h-full flex flex-col items-center justify-center text-center gap-3 py-10">
                  <div className="text-4xl text-chromeIndigo/40">💬</div>
                  <div>
                    <p className="font-bold text-xs text-chromeIndigo uppercase tracking-wider">
                      Session Not Started
                    </p>
                    <p className="text-xs text-carbon/60 mt-1">
                      대본을 입력하고 페르소나 카드를 선택하여 리허설을 시작해보세요.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="w-full flex flex-col gap-4 text-left">
                  {qaHistory.map((item, idx) => (
                    <div key={idx} className="flex flex-col gap-3">
                      {/* Persona Question */}
                      <div className="p-3 max-w-[85%] border font-mono text-sm bg-white self-start border-chromeIndigo/30 text-carbon flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-4 text-[9px] font-bold uppercase opacity-60 border-b border-current/10 pb-1 mb-1">
                          <span>{selectedPersona ? getPersonaLabel(selectedPersona) : "질문자"}</span>
                          <span>Q{idx + 1}</span>
                        </div>
                        <p className="whitespace-pre-wrap leading-relaxed">{item.question}</p>

                        {/* Sample Answer toggle button — only show on unanswered (last) question or past questions */}
                        {!item.answer && !isRoundEnded && (
                          <button
                            onClick={() => fetchSampleAnswer(idx, item.question)}
                            disabled={sampleAnswerLoading === idx}
                            className="mt-2 self-start bg-periwinkle text-carbon border-t border-t-white/50 border-b border-b-chromeIndigo/50 border-x border-x-white/20 px-2 py-0.5 label-btn-uppercase text-[10px] font-bold hover:bg-canvas transition-colors disabled:opacity-60"
                          >
                            {sampleAnswerLoading === idx
                              ? "⏳ 생성 중..."
                              : sampleAnswerVisible[idx]
                                ? "▲ 모범답안 숨기기"
                                : "💡 모범답안 보기"}
                          </button>
                        )}

                        {/* Sample Answer collapsible panel */}
                        {sampleAnswerVisible[idx] && (
                          <div className="mt-2 border-t-2 border-t-amber border-x border-x-amber/40 border-b border-b-amber/40 bg-amber/10 p-2 flex flex-col gap-1.5">
                            <p className="text-[9px] font-bold text-amber uppercase tracking-wider">
                              ⚠️ 참고용입니다. 그대로 베끼지 말고 본인만의 답변을 작성해보세요.
                            </p>
                            {sampleAnswerLoading === idx || !sampleAnswerCache[idx] ? (
                              <p className="text-[11px] text-carbon/60 italic">모범답안을 생성하고 있습니다...</p>
                            ) : (
                              <p className="text-[11px] text-carbon font-mono whitespace-pre-wrap leading-relaxed">
                                {sampleAnswerCache[idx]}
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      {/* User Answer (if provided) */}
                      {item.answer && (
                        <div className="p-3 max-w-[85%] border font-mono text-sm bg-carbon text-white self-end border-white/20 flex flex-col gap-1">
                          <div className="flex items-center justify-between gap-4 text-[9px] font-bold uppercase opacity-60 border-b border-current/10 pb-1 mb-1">
                            <span>나 (답변)</span>
                            <span>A{idx + 1}</span>
                          </div>
                          <p className="whitespace-pre-wrap leading-relaxed">{item.answer}</p>
                        </div>
                      )}
                    </div>
                  ))}

                  {/* Loading Bevel Indicator */}
                  {isLoading && (
                    <div className="bg-white border border-chromeIndigo/30 p-3 max-w-[80%] self-start flex items-center gap-2">
                      <span className="w-2 h-2 bg-signal animate-ping"></span>
                      <span className="text-xs font-bold font-mono text-carbon/60 uppercase">
                        질문을 생각하는 중...
                      </span>
                    </div>
                  )}

                  {/* Y2K Beveled Error Alert with Retry */}
                  {errorMsg && (
                    <div className="bg-white border-2 border-red-600 p-4 mt-2 text-center flex flex-col gap-3">
                      <p className="text-xs font-bold text-red-600 uppercase tracking-widest">
                        ⚠️ ERROR OCCURRED (에러 발생)
                      </p>
                      <p className="text-xs text-carbon">{errorMsg}</p>
                      <div className="flex justify-center gap-3 mt-1">
                        {retryAction && (
                          <button
                            onClick={() => {
                              setErrorMsg(null);
                              retryAction();
                            }}
                            className="bg-amber text-carbon border-t-2 border-t-white/60 border-b-2 border-b-black/60 border-x border-x-white/25 px-3 py-1.5 label-btn-uppercase text-[11px] font-bold hover:bg-amber/90 active:translate-y-[1px]"
                          >
                            RETRY (재시도)
                          </button>
                        )}
                        <button
                          onClick={resetSession}
                          className="bg-carbon text-white border-t-2 border-t-white/30 border-b-2 border-b-black border-x border-x-white/25 px-3 py-1.5 label-btn-uppercase text-[11px] font-bold hover:bg-neutral-800 active:translate-y-[1px]"
                        >
                          CANCEL (리허설 종료)
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Round Completion Block */}
                  {isRoundEnded && (
                    <div className="flex flex-col gap-3 mt-2">

                      {/* AI Feedback Card (info-box style: white bg, amber header tab) */}
                      {isFeedbackLoading ? (
                        <div className="bg-white border border-chromeIndigo/30 p-3 flex items-center gap-2">
                          <span className="w-2 h-2 bg-amber animate-ping flex-shrink-0"></span>
                          <span className="text-xs font-bold font-mono text-carbon/60 uppercase">
                            피드백을 분석하는 중...
                          </span>
                        </div>
                      ) : feedbackResult ? (
                        <div className="border border-amber/60 bg-white flex flex-col">
                          {/* Amber header tab */}
                          <div className="bg-amber px-3 py-1.5 flex items-center justify-between">
                            <span className="label-btn-uppercase text-[11px] font-bold text-carbon tracking-wider">
                              📋 {selectedPersona ? getPersonaLabel(selectedPersona) : ""} 피드백
                            </span>
                            {/* Score badge */}
                            <span
                              className="text-white font-black text-lg leading-none"
                              style={{ textShadow: "1px 1px 0 #21242e" }}
                            >
                              {feedbackResult.score}
                              <span className="text-[11px] font-bold opacity-80">/10</span>
                            </span>
                          </div>
                          {/* Body */}
                          <div className="p-3 flex flex-col gap-2 text-left">
                            <div className="flex gap-2 items-start">
                              <span className="text-[10px] font-black uppercase text-signal mt-0.5 flex-shrink-0 w-10">강점</span>
                              <p className="text-xs text-carbon leading-relaxed">{feedbackResult.strengths}</p>
                            </div>
                            <div className="border-t border-chromeIndigo/15 pt-2 flex gap-2 items-start">
                              <span className="text-[10px] font-black uppercase text-chromeIndigo mt-0.5 flex-shrink-0 w-10">개선</span>
                              <p className="text-xs text-carbon leading-relaxed">{feedbackResult.improvements}</p>
                            </div>
                          </div>
                        </div>
                      ) : null}

                      {/* Congratulations + action buttons */}
                      <div className="bg-white border-2 border-amber/70 p-4 text-center flex flex-col gap-3">
                        <p className="text-sm font-bold text-chromeIndigo">
                          🎉 리허설 수고하셨습니다!
                        </p>
                        <p className="text-xs text-carbon/70">
                          {sheetSaveStatus === "saving" && "📊 구글 시트에 기록을 업로드하고 있습니다..."}
                          {sheetSaveStatus === "success" && "✅ 구글 시트에 대화 기록이 자동으로 기록되었습니다."}
                          {sheetSaveStatus === "error" && "⚠️ 구글 시트 저장에 실패했으나 대화 기록 다운로드가 가능합니다."}
                          {!["saving", "success", "error"].includes(sheetSaveStatus) && "질문답변 리허설 1라운드(꼬리질문 3회)가 완료되었습니다."}
                        </p>
                        <div className="flex justify-center gap-3 mt-1">
                          <button
                            onClick={downloadLogs}
                            disabled={isGeneratingTitle || isFeedbackLoading}
                            className="bg-amber text-carbon border-t-2 border-t-white/60 border-b-2 border-b-black/60 border-x border-x-white/25 px-3 py-1.5 label-btn-uppercase text-[11px] font-bold hover:bg-amber/90 active:translate-y-[1px] disabled:opacity-50"
                          >
                            {isGeneratingTitle ? "⏳ 제목 생성 중..." : "📥 텍스트 파일로 저장"}
                          </button>
                          <button
                            onClick={continueWithOtherPersona}
                            disabled={isGeneratingTitle || isFeedbackLoading}
                            className="bg-signal text-white border-t-2 border-t-white/60 border-b-2 border-b-black/60 border-x border-x-white/25 px-3 py-1.5 label-btn-uppercase text-[11px] font-bold hover:bg-orange-500 active:translate-y-[1px] disabled:opacity-50"
                          >
                            🔄 다른 페르소나로 계속하기
                          </button>
                        </div>
                      </div>

                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Answer Input Box (Shown only when session is active, not loading, not in error, and not round ended) */}
            {selectedPersona && qaHistory.length > 0 && !isRoundEnded && !errorMsg && (
              <form onSubmit={submitAnswer} className="flex gap-2 mt-2">
                <input
                  type="text"
                  className="flex-1 bg-white border border-chromeIndigo/45 p-2 text-sm focus:outline-none focus:border-chromeIndigo text-carbon placeholder-carbon/40 font-mono"
                  placeholder="질문에 대한 답변을 입력해주세요..."
                  value={currentAnswer}
                  onChange={(e) => setCurrentAnswer(e.target.value)}
                  disabled={isLoading}
                />
                <button
                  type="submit"
                  disabled={isLoading || currentAnswer.trim() === ""}
                  className="bg-signal text-white border-t-2 border-t-white/60 border-b-2 border-b-black/60 border-x border-x-white/20 px-4 py-2 label-btn-uppercase text-xs font-bold hover:bg-orange-500 active:translate-y-[1px] disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1"
                >
                  제출
                </button>
              </form>
            )}

            {/* Action Bar (Download & Session Status) */}
            <div className="flex justify-between items-center gap-4 border-t border-chromeIndigo/20 pt-3">
              <span className="text-[11px] font-bold text-carbon/60 uppercase">
                STATUS: {isRoundEnded ? "ROUND ENDED" : selectedPersona ? `ACTIVE - ${followUpCount}/3 FOLLOW-UPS` : "WAITING FOR START"}
              </span>
              <button 
                onClick={downloadLogs}
                disabled={!selectedPersona || qaHistory.length === 0 || isGeneratingTitle}
                className="bg-amber border-t-2 border-t-white/50 border-b-2 border-b-black/60 border-x border-x-white/20 px-3 py-1.5 label-btn-uppercase text-[11px] font-bold text-carbon hover:bg-amber/90 active:translate-y-[1px] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isGeneratingTitle ? "⏳ 제목 생성 중..." : "📥 DOWNLOAD RECORD (.TXT)"}
              </button>
            </div>
          </section>

        </main>

        {/* Footer */}
        <footer className="bg-carbon bg-halftone border-b-2 border-chromeIndigo p-4 text-center text-white/50 text-[10px] flex flex-col sm:flex-row justify-between items-center gap-2">
          <span>© 2001 ASK AI SYSTEMS. ALL RIGHTS RESERVED.</span>
          <div className="flex gap-4">
            <a href="#" className="hover:underline">PRIVACY POLICY</a>
            <a href="#" className="hover:underline">CUSTOMER SUPPORT</a>
          </div>
        </footer>
        
      </div>

      {/* 5) User Guide Modal Overlay */}
      {showGuideModal && (
        <div 
          className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-50"
          onClick={() => setShowGuideModal(false)}
        >
          {/* Bevel Panel Modal Content */}
          <div 
            className="w-full max-w-[500px] bg-white border-t-2 border-t-white border-b-2 border-b-chromeIndigo border-x border-x-chromeIndigo/50 p-5 shadow-2xl relative flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()} // Prevent closing when clicking inside
          >
            {/* Modal Header */}
            <div className="bg-canvas border border-chromeIndigo/40 px-3 py-1 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-chromeIndigo text-xs">■</span>
                <h3 className="label-btn-uppercase text-xs font-bold text-chromeIndigo">
                  에스크 AI 사용 설명서
                </h3>
              </div>
              <button 
                onClick={() => setShowGuideModal(false)}
                className="text-chromeIndigo hover:text-red-600 font-bold text-sm transition-colors"
              >
                ✕
              </button>
            </div>

            {/* Modal Body (Recessed look) */}
            <div className="bg-platinum border-t-2 border-t-chromeIndigo border-l-2 border-l-chromeIndigo border-b border-b-white border-r border-r-white p-4 text-xs text-carbon flex flex-col gap-3 font-mono leading-relaxed max-h-[350px] overflow-y-auto">
              <p className="font-bold border-b border-chromeIndigo/20 pb-1 text-chromeIndigo uppercase tracking-wider text-[10px]">
                리허설 진행 가이드
              </p>
              <ul className="flex flex-col gap-2.5">
                <li className="flex gap-2">
                  <span className="font-bold text-chromeIndigo">1.</span>
                  <span>발표자료(대본)를 텍스트로 붙여넣으세요.</span>
                </li>
                <li className="flex gap-2">
                  <span className="font-bold text-chromeIndigo">2.</span>
                  <span>질문할 페르소나(교수 / 투자자 / 까다로운 학생)를 선택하세요.</span>
                </li>
                <li className="flex gap-2">
                  <span className="font-bold text-chromeIndigo">3.</span>
                  <span>AI의 질문에 답변을 작성하고 제출하세요.</span>
                </li>
                <li className="flex gap-2">
                  <span className="font-bold text-chromeIndigo">4.</span>
                  <span>같은 페르소나가 최대 3번까지 꼬리질문을 이어갑니다.</span>
                </li>
                <li className="flex gap-2">
                  <span className="font-bold text-chromeIndigo">5.</span>
                  <span>라운드가 끝나면 대화 내용이 자동으로 구글시트에 기록됩니다. 단, 구글시트는 관리자만 열람할 수 있어요.</span>
                </li>
                <li className="flex gap-2">
                  <span className="font-bold text-chromeIndigo">6.</span>
                  <span>이전 기록이 필요하면 관리자에게 문의해주세요. 페이지를 나가거나 새로고침하면 화면의 내용이 사라지니, 보관하고 싶다면 미리 텍스트 파일로 저장해주세요.</span>
                </li>
                <li className="flex gap-2">
                  <span className="font-bold text-chromeIndigo">7.</span>
                  <span>다른 페르소나를 선택해서 계속 연습할 수 있습니다.</span>
                </li>
              </ul>
            </div>

            {/* Modal Footer */}
            <div className="flex justify-end">
              <button
                onClick={() => setShowGuideModal(false)}
                className="bg-carbon text-white border-t-2 border-t-white/30 border-b-2 border-b-black border-x border-x-white/10 px-4 py-1.5 label-btn-uppercase text-xs font-bold hover:bg-neutral-800 active:translate-y-[1px]"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
