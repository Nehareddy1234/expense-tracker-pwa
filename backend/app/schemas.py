"""Pydantic request/response models. All money fields are integer paise."""

from datetime import date
import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

CategoryType = Literal["locked", "flexible"]
CategoryIcon = Literal["wallet", "home", "food", "car", "heart", "star", "shopping", "plane", "coffee", "school", "pets", "savings"]


class CategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    type: CategoryType
    flexibility: int = Field(ge=0, le=100)
    pain_weight: int = Field(ge=1, le=10)
    voice_keywords: list[str] = Field(default_factory=list, max_length=30)
    icon: CategoryIcon = "wallet"

    @field_validator("voice_keywords")
    @classmethod
    def clean_voice_keywords(cls, values):
        cleaned = [value.strip() for value in values]
        if any(not value or len(value) > 40 for value in cleaned):
            raise ValueError("voice keywords must be 1-40 characters")
        if len({value.casefold() for value in cleaned}) != len(cleaned):
            raise ValueError("voice keywords must be unique")
        return cleaned


class CategoryPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    type: CategoryType | None = None
    flexibility: int | None = Field(default=None, ge=0, le=100)
    pain_weight: int | None = Field(default=None, ge=1, le=10)
    voice_keywords: list[str] | None = Field(default=None, max_length=30)
    icon: CategoryIcon | None = None

    @field_validator("voice_keywords")
    @classmethod
    def clean_voice_keywords(cls, values):
        if values is None:
            return values
        cleaned = [value.strip() for value in values]
        if any(not value or len(value) > 40 for value in cleaned):
            raise ValueError("voice keywords must be 1-40 characters")
        if len({value.casefold() for value in cleaned}) != len(cleaned):
            raise ValueError("voice keywords must be unique")
        return cleaned


class EnvelopeFunding(BaseModel):
    category_id: int = Field(gt=0, strict=True)
    amount_paise: int = Field(gt=0, strict=True)


class FundedCategoryIn(CategoryIn):
    budget_paise: int = Field(gt=0, strict=True)
    funding: list[EnvelopeFunding] = Field(min_length=1, max_length=20)

    @model_validator(mode="after")
    def funding_matches_budget(self):
        ids = [move.category_id for move in self.funding]
        if len(set(ids)) != len(ids):
            raise ValueError("Each source envelope may be listed only once")
        if sum(move.amount_paise for move in self.funding) != self.budget_paise:
            raise ValueError("Funding amounts must sum exactly to budget_paise")
        return self


class BalanceMove(BaseModel):
    category_id: int = Field(gt=0, strict=True)
    amount_paise: int = Field(gt=0, strict=True)


class CategoryBalanceSetIn(BaseModel):
    target_balance_paise: int = Field(ge=0, strict=True)
    moves: list[BalanceMove] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def unique_counterparties(self):
        ids = [move.category_id for move in self.moves]
        if len(set(ids)) != len(ids):
            raise ValueError("Each envelope may be listed only once")
        return self


class ArchiveCategoryIn(BaseModel):
    to_category_id: int | None = Field(default=None, gt=0, strict=True)


class CategoryOut(BaseModel):
    id: int
    name: str
    type: CategoryType
    flexibility: int
    pain_weight: int
    voice_keywords: list[str]
    icon: CategoryIcon = "wallet"
    archived: bool
    created_at: str


class SplitIn(BaseModel):
    """One share of an income split. category_id None = Unallocated.
    Provide exactly one of amount_paise / percent."""

    category_id: int | None = None
    amount_paise: int | None = Field(default=None, ge=0)
    percent: str | None = None

    @field_validator("percent")
    @classmethod
    def validate_percent(cls, value):
        if value is None:
            return value
        if not re.fullmatch(r"\d{1,3}(?:\.\d{1,2})?", value):
            raise ValueError("percent must be a decimal string with at most two places")
        bp = int(value.split(".")[0]) * 100 + int((value.split(".")[1] if "." in value else "").ljust(2, "0"))
        if not 1 <= bp <= 10000:
            raise ValueError("percent must be greater than 0 and at most 100")
        return value

    @model_validator(mode="after")
    def one_of_amount_or_percent(self):
        if (self.amount_paise is None) == (self.percent is None):
            raise ValueError("Provide exactly one of amount_paise or percent")
        return self


class IncomeIn(BaseModel):
    amount_paise: int = Field(gt=0)
    income_date: date
    note: str | None = None
    splits: list[SplitIn] = []
    template_id: int | None = None

    @model_validator(mode="after")
    def splits_or_template(self):
        if self.template_id is not None and self.splits:
            raise ValueError("Provide either splits or template_id, not both")
        return self


class SplitOut(BaseModel):
    category_id: int | None
    category_name: str
    amount_paise: int


class IncomeOut(BaseModel):
    id: int
    amount_paise: int
    note: str | None
    income_date: str
    created_at: str
    splits: list[SplitOut]
    unallocated_paise: int


class TemplateIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    items: list[SplitIn] = Field(min_length=1)

    @model_validator(mode="after")
    def percent_only(self):
        for it in self.items:
            if it.percent is None:
                raise ValueError("Template items must use percent")
        total = sum(percent_to_bp(it.percent) for it in self.items)
        if total > 10000:
            raise ValueError("Template percentages must sum to <= 100")
        return self


def percent_to_bp(value: str | None) -> int:
    if value is None:
        raise ValueError("percent is required")
    whole, _, fraction = value.partition(".")
    return int(whole) * 100 + int(fraction.ljust(2, "0"))


def bp_to_percent(bp: int) -> str:
    return f"{bp // 100}.{bp % 100:02d}"


class TemplateOut(BaseModel):
    id: int
    name: str
    created_at: str
    items: list[dict]  # [{category_id, category_name, percent}]


class ExpenseIn(BaseModel):
    category_id: int
    amount_paise: int = Field(gt=0)
    description: str | None = None
    expense_date: date


class ExpenseOut(BaseModel):
    id: int
    category_id: int
    category_name: str
    amount_paise: int
    description: str | None
    expense_date: str
    created_at: str


class MoveIn(BaseModel):
    category_id: int
    amount_paise: int = Field(gt=0)


class RebalanceIn(BaseModel):
    moves: list[MoveIn] = Field(min_length=1)


class TargetIn(BaseModel):
    category_id: int
    amount_paise: int = Field(ge=0)


class BudgetSetIn(BaseModel):
    targets: list[TargetIn] = Field(min_length=1)
