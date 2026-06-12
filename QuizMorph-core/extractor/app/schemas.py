from typing import List, Optional, Tuple
from pydantic import BaseModel, Field

# ── Output contract (mirrors QuizMorph-core/src/common/extraction.schema.ts) ──

QUESTION_TYPES = {
    "MULTIPLE_CHOICE",
    "TRUE_FALSE",
    "SHORT_ANSWER",
    "PARAGRAPH",
    "NUMERIC",
    "MATCHING",
    "UNKNOWN",
}


class Option(BaseModel):
    label: str = ""
    text: str = ""


class OutQuestion(BaseModel):
    order: int
    type: str = "UNKNOWN"
    text: str = ""
    passageRef: Optional[int] = None
    options: List[Option] = Field(default_factory=list)
    answer: Optional[str] = None
    figureRefs: List[int] = Field(default_factory=list)
    explanation: Optional[str] = None
    sourcePage: Optional[int] = None
    confidence: Optional[float] = None


class OutPassage(BaseModel):
    order: int
    text: str = ""


class OutAsset(BaseModel):
    ref: int
    kind: str = "FIGURE"
    page: int
    bbox: Tuple[float, float, float, float]
    dataBase64: str


class ExtractionResult(BaseModel):
    pageCount: int = 0
    passages: List[OutPassage] = Field(default_factory=list)
    questions: List[OutQuestion] = Field(default_factory=list)
    assets: List[OutAsset] = Field(default_factory=list)


# ── Per-page LLM response (what the model returns for ONE page) ──

class LLMOption(BaseModel):
    label: str = ""
    text: str = ""


class LLMQuestion(BaseModel):
    type: str = "UNKNOWN"
    text: str = ""
    passageRef: Optional[int] = None  # local index into THIS page's passages
    options: List[LLMOption] = Field(default_factory=list)
    answer: Optional[str] = None
    figureRefs: List[int] = Field(default_factory=list)  # GLOBAL asset refs
    explanation: Optional[str] = None


class LLMPassage(BaseModel):
    text: str = ""


class LLMPageResult(BaseModel):
    passages: List[LLMPassage] = Field(default_factory=list)
    questions: List[LLMQuestion] = Field(default_factory=list)
