import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { GEMINI_MODEL_NAME } from "../../../lib/constants";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
});

export async function POST(request: Request) {
  try {
    const { persona, qaHistory } = await request.json();

    if (!persona || !qaHistory || !Array.isArray(qaHistory)) {
      return NextResponse.json(
        { error: "persona and qaHistory are required." },
        { status: 400 }
      );
    }

    let personaLabel = "";
    let evaluationFocus = "";
    switch (persona) {
      case "professor":
        personaLabel = "깐깐한 교수님";
        evaluationFocus =
          "학술적 엄밀성, 논리적 일관성, 연구 방법론의 적절성, 근거의 충분함을 기준으로 평가해주세요.";
        break;
      case "investor":
        personaLabel = "날카로운 투자자";
        evaluationFocus =
          "시장성, 수익 모델의 명확성, 경쟁 우위, 확장 가능성에 대한 답변의 설득력을 기준으로 평가해주세요.";
        break;
      case "student":
        personaLabel = "까다로운 대학생";
        evaluationFocus =
          "실현 가능성, 실제 사용자 관점에서의 유용성, 세부 구현 디테일의 충실도를 기준으로 평가해주세요.";
        break;
    }

    const qaText = qaHistory
      .map(
        (item: { question: string; answer: string }, idx: number) =>
          `Q${idx + 1}: ${item.question}\nA${idx + 1}: ${item.answer || "(답변 없음)"}`
      )
      .join("\n\n");

    const systemInstruction =
      "당신은 발표 코칭 전문가입니다. 발표자의 Q&A 답변들을 평가하고 건설적인 피드백을 제공합니다. 반드시 한국어로만 작성하세요. 응답은 JSON 형식으로만 제공하세요.";

    const prompt = `[페르소나]\n${personaLabel}\n\n[평가 기준]\n${evaluationFocus}\n\n[Q&A 대화 기록]\n${qaText}\n\n위 Q&A 대화를 바탕으로 발표자의 답변을 평가해주세요. strengths는 1~2문장, improvements는 1~2문장, score는 10점 만점의 정수로 제공해주세요.`;

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL_NAME,
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            strengths: { type: "STRING" },
            improvements: { type: "STRING" },
            score: { type: "NUMBER" },
          },
          required: ["strengths", "improvements", "score"],
        },
      },
    });

    const responseText = response.text;
    if (!responseText) {
      throw new Error("No text response from Gemini API");
    }

    const data = JSON.parse(responseText);
    return NextResponse.json({
      strengths: data.strengths,
      improvements: data.improvements,
      score: Math.min(10, Math.max(0, Math.round(data.score))),
    });
  } catch (error: any) {
    console.error("Feedback API Error:", error);
    return NextResponse.json(
      { error: error.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}
