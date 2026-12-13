"""
Gemini AI service for text improvement and summarization.

This service provides AI-powered capabilities for:
- Improving text phrasing (e.g., security findings, descriptions)
- Generating remediation summaries from detailed instructions
- Automatic model fallback on rate limiting (429 errors)
"""

from __future__ import annotations

import json
import logging
import re
import time
import urllib.error
import urllib.request
from typing import Optional

_log = logging.getLogger(__name__)


class GeminiService:
    """
    Service for interacting with Google's Gemini AI API.

    Supports multiple models with automatic fallback on rate limiting.
    """

    # Default system prompts
    EXEC_SUMMARY_SYSTEM_PROMPT = (
        "You are a senior cloud security consultant writing a CSPM assessment report. "
        "Given a list of cloud security findings, write a professional executive summary "
        "consisting of exactly 3 paragraphs:\n"
        "1. Overall cloud security posture — tone should reflect the severity distribution.\n"
        "2. Key risk areas and root causes identified across the findings.\n"
        "3. Recommended immediate priorities and remediation direction.\n\n"
        "Rules:\n"
        "- Write in formal, professional Hebrew.\n"
        "- Keep technical terms in English (IAM, S3, VPC, MFA, RBAC, GCP, AWS, Azure, "
        "Kubernetes, Cloud Run, etc.).\n"
        "- Do NOT use bullet points — write flowing paragraphs only.\n"
        "- Focus on patterns, root causes, and business impact — not individual finding details.\n"
        "- Return ONLY the 3 paragraphs. No headers, no markdown, no extra text."
    )

    DEFAULT_IMPROVE_SYSTEM_PROMPT = (
        "You are a senior cloud security consultant writing a CSPM assessment report. "
        "Your task is to improve the phrasing of the given text. "
        "Rules:\n"
        "- Write in professional Hebrew. Use common English technical terms as-is "
        "(e.g. IAM, S3 Bucket, RBAC, VPC, MFA, encryption at rest) — do not translate them.\n"
        "- Be concise and precise. Avoid filler words.\n"
        "- Use formal but readable tone suitable for a security report delivered to management.\n"
        "- Preserve the original meaning and all technical details.\n"
        "- Return ONLY the improved text, nothing else. No explanations, no markdown.\n"
        "- The input may start with a [שדה: ...] tag indicating the field context. "
        "Use it to understand the context but NEVER include it in your output."
    )

    DEFAULT_SUMMARIZE_SYSTEM_PROMPT = (
        "You are a senior cloud security consultant. "
        "Given a cloud security finding and its remediation instructions, explain in 2-3 short sentences "
        "the LOGIC and REASONING behind the remediation steps — WHY these steps fix the problem, "
        "what security risk they mitigate, and what could happen if left unaddressed. "
        "Be clear, concise, and easy to understand. Avoid jargon where possible. "
        "Do NOT repeat the remediation steps themselves. Do NOT include CLI commands or code. "
        "Write in Hebrew. Technical terms like IAM, S3, VPC, MFA, RBAC, WAF, GCP, AWS, Azure, firewall should stay in English."
    )

    def __init__(
        self,
        api_key: str,
        models: Optional[list[str]] = None,
        default_model: Optional[str] = None,
        timeout: int = 30,
        max_retries: int = 3
    ):
        """
        Initialize the Gemini AI service.

        Args:
            api_key: Google AI API key for Gemini
            models: List of model names to try (in order). Defaults to standard Gemini models.
            default_model: Default model to use first. If None, uses first model in list.
            timeout: Request timeout in seconds
            max_retries: Maximum retry attempts per model

        Raises:
            ValueError: If api_key is empty
        """
        if not api_key:
            raise ValueError("API key is required")

        self.api_key = api_key
        self.models = models or [
            "gemini-2.5-flash",  # Stable production - fast and cost-effective
            "gemini-2.5-pro",    # Stable production - higher quality
        ]
        self.default_model = default_model or self.models[0]
        self.timeout = timeout
        self.max_retries = max_retries

        if self.default_model not in self.models:
            raise ValueError(f"Default model {self.default_model} not in models list")

    def improve_text(
        self,
        text: str,
        field_context: Optional[str] = None,
        model: Optional[str] = None,
        system_prompt: Optional[str] = None,
        temperature: float = 0.4,
        max_tokens: int = 2048
    ) -> tuple[str, str]:
        """
        Improve the phrasing of given text using AI.

        Args:
            text: Text to improve
            field_context: Optional context hint (e.g., "title", "description")
            model: Specific model to use. If None, uses default_model.
            system_prompt: Custom system prompt. If None, uses default.
            temperature: Sampling temperature (0.0-1.0)
            max_tokens: Maximum output tokens

        Returns:
            Tuple of (improved_text, model_used)

        Raises:
            ValueError: If text is empty or too long
            RuntimeError: If all models fail or content is blocked
        """
        if not text or not text.strip():
            raise ValueError("Text cannot be empty")

        if len(text) > 5000:
            raise ValueError("Text too long (max 5000 chars)")

        # Build user prompt with optional field context
        user_prompt = text
        if field_context:
            user_prompt = f"[שדה: {field_context}]\n{text}"

        system_prompt = system_prompt or self.DEFAULT_IMPROVE_SYSTEM_PROMPT

        # Call Gemini with single model (no fallback for improve_text by default)
        result_text, used_model = self._call_gemini(
            prompt=user_prompt,
            system_prompt=system_prompt,
            model=model or self.default_model,
            temperature=temperature,
            max_tokens=max_tokens,
            enable_fallback=False  # Don't fallback for simple improvements
        )

        # Strip field hint tag if the model echoed it back
        if result_text.startswith("[שדה:"):
            idx = result_text.find("]")
            if idx != -1:
                result_text = result_text[idx + 1:].strip()

        return result_text, used_model

    def summarize_remediation(
        self,
        title: str,
        description: str = "",
        remediation: str = "",
        model: Optional[str] = None,
        system_prompt: Optional[str] = None,
        temperature: float = 0.3,
        max_tokens: int = 4096
    ) -> tuple[str, str]:
        """
        Generate a summary explaining the logic behind remediation steps.

        Args:
            title: Finding title
            description: Finding description
            remediation: Detailed remediation instructions
            model: Preferred model to try first. Falls back to other models on 429.
            system_prompt: Custom system prompt. If None, uses default.
            temperature: Sampling temperature (0.0-1.0)
            max_tokens: Maximum output tokens

        Returns:
            Tuple of (summary, model_used)

        Raises:
            ValueError: If all inputs are empty or too long
            RuntimeError: If all models fail or content is blocked
        """
        if not title and not remediation:
            raise ValueError("At least title or remediation must be provided")

        # Truncate long remediation text
        if len(remediation) > 5000:
            remediation = remediation[:5000]

        # Build structured prompt
        prompt_parts = []
        if title:
            prompt_parts.append(f"Finding: {title}")
        if description:
            prompt_parts.append(f"Description: {description}")
        if remediation:
            prompt_parts.append(f"Remediation instructions:\n{remediation}")

        user_prompt = "\n\n".join(prompt_parts)
        system_prompt = system_prompt or self.DEFAULT_SUMMARIZE_SYSTEM_PROMPT

        # Call Gemini with fallback enabled for summaries
        return self._call_gemini(
            prompt=user_prompt,
            system_prompt=system_prompt,
            model=model,
            temperature=temperature,
            max_tokens=max_tokens,
            enable_fallback=True  # Enable model fallback for critical summaries
        )

    def generate_exec_summary(
        self,
        findings: list[dict],
        client: str = "",
        model: Optional[str] = None,
        temperature: float = 0.5,
        max_tokens: int = 4096
    ) -> tuple[str, str]:
        """
        Generate a 3-paragraph Hebrew executive summary from a findings list.

        Args:
            findings: List of finding dicts with title, severity, category, exception fields
            client: Client/product name for context
            model: Preferred model. Falls back on 429.
            temperature: Sampling temperature
            max_tokens: Maximum output tokens

        Returns:
            Tuple of (summary_text, model_used)

        Raises:
            ValueError: If findings list is empty
            RuntimeError: If all models fail or content is blocked
        """
        if not findings:
            raise ValueError("Findings list cannot be empty")

        severity_counts: dict[str, int] = {}
        lines = []
        for f in findings:
            sev = f.get("severity", "unknown")
            severity_counts[sev] = severity_counts.get(sev, 0) + 1
            excepted = bool((f.get("exception") or {}).get("active", False))
            cat = f.get("category", "")
            title = (f.get("title") or "")[:200]
            line = f"- [{sev.upper()}] [{cat}] {title}"
            if excepted:
                line += " (מוחרג)"
            lines.append(line)

        summary_line = ", ".join(f"{k}: {v}" for k, v in severity_counts.items())
        prompt = f"לקוח: {client}\n" if client else ""
        prompt += f"סיכום חומרות: {summary_line}\n\nרשימת ממצאים:\n" + "\n".join(lines)

        critical_count = severity_counts.get("critical", 0)
        high_and_above = critical_count + severity_counts.get("high", 0)
        if critical_count < 4 and high_and_above <= 10:
            prompt += (
                "\n\n[הנחיית טון]: מספר הממצאים הקריטיים וה-High נמוך. "
                "השתמש בטון מאוזן ומקצועי. "
                "אל תשתמש בביטויים כמו 'חשיפות אבטחה משמעותיות' או ניסוח דרמטי מדי. "
                "הדגש שיפורים אפשריים ותחומים לחיזוק, לא סכנה חמורה."
            )

        return self._call_gemini(
            prompt=prompt,
            system_prompt=self.EXEC_SUMMARY_SYSTEM_PROMPT,
            model=model,
            temperature=temperature,
            max_tokens=max_tokens,
            enable_fallback=True
        )

    KEY_TOPICS_SYSTEM_PROMPT = (
        "You are a cybersecurity consultant. Based on the provided security findings, "
        "generate 3-5 concise key topic strings in Hebrew that summarize the main security themes. "
        "Output one topic per line, no numbering, no markdown, no bullet points. "
        "Keep technical terms (IAM, S3, VPC, API, CSPM, KSPM, etc.) in English. "
        "Each topic should be 3-8 words maximum."
    )

    def generate_key_topics(
        self,
        findings: list,
        client: str = "",
        model: "Optional[str]" = None,
        temperature: float = 0.4,
        max_tokens: int = 512
    ) -> "tuple[str, str]":
        """
        Generate 3-5 concise Hebrew key topic strings from a findings list.

        Args:
            findings: List of finding dicts with title and severity fields
            client: Client/product name for context (currently unused in prompt)
            model: Preferred model. Falls back on 429.
            temperature: Sampling temperature
            max_tokens: Maximum output tokens

        Returns:
            Tuple of (topics_text, model_used)

        Raises:
            ValueError: If findings list is empty
            RuntimeError: If all models fail or content is blocked
        """
        if not findings:
            raise ValueError("findings list is empty")

        lines = []
        for f in findings[:500]:
            sev = str(f.get("severity", "unknown"))
            title = str(f.get("title", ""))
            lines.append(f"{sev}: {title}")

        user_prompt = "\n".join(lines)

        return self._call_gemini(
            prompt=user_prompt,
            system_prompt=self.KEY_TOPICS_SYSTEM_PROMPT,
            model=model,
            temperature=temperature,
            max_tokens=max_tokens,
            enable_fallback=True,
        )

    REGRESSION_TREND_SYSTEM_PROMPT = (
        "You are a senior cloud security consultant writing a CSPM assessment report. "
        "You are given data comparing two consecutive security assessment snapshots for the same product. "
        "Write a professional regression trend analysis consisting of exactly 2-3 sentences:\n"
        "1. Describe the overall security posture trend (improving / stable / regressing) based on risk score change.\n"
        "2. Highlight any zombie findings (previously excepted findings that reappeared) and their impact.\n"
        "3. If new findings appeared, note their significance.\n\n"
        "Rules:\n"
        "- Write in formal, professional Hebrew.\n"
        "- Keep technical terms in English (IAM, S3, VPC, MFA, RBAC, GCP, AWS, Azure, Kubernetes, etc.).\n"
        "- Do NOT use bullet points — write flowing prose only.\n"
        "- Do NOT repeat raw numbers from the data verbatim — synthesize them into insights.\n"
        "- Return ONLY the 2-3 sentences. No headers, no markdown, no extra text."
    )

    def generate_regression_trend(
        self,
        prev_snapshot_data: dict,
        curr_findings: list,
        zombies: list,
        curr_risk_score: int | None = None,
        model: str | None = None,
        temperature: float = 0.4,
        max_tokens: int = 2048,
    ) -> tuple[str, str]:
        """
        Generate a Hebrew regression trend paragraph comparing two consecutive snapshots.

        Args:
            prev_snapshot_data: Previous snapshot dict (may contain riskScore, findings, meta).
            curr_findings: Current list of finding dicts.
            zombies: List of zombie finding dicts (previously excepted, now reappeared).
            curr_risk_score: Pre-computed risk score for current findings, or None.
            model: Preferred Gemini model. Falls back on 429.
            temperature: Sampling temperature.
            max_tokens: Maximum output tokens.

        Returns:
            Tuple of (trend_text, model_used)

        Raises:
            RuntimeError: If all models fail or content is blocked.
        """
        # Extract previous snapshot metadata
        prev_findings = prev_snapshot_data.get("findings") or []
        prev_risk = prev_snapshot_data.get("riskScore")
        if prev_risk is None:
            # Compute from snapshot if not stored
            prev_weights = {"critical": 4, "high": 3, "medium": 2, "low": 1}
            prev_risk = sum(
                prev_weights.get(str(f.get("severity", "")).lower(), 0)
                for f in prev_findings
                if isinstance(f, dict)
                and not (isinstance(f.get("exception"), dict) and f["exception"].get("active"))
            )

        prev_total = len(prev_findings)
        # Temporary exceptions (exception.temp) are "review next cycle", not a
        # standing exclusion, so they are not counted as baseline exceptions.
        prev_excepted = sum(
            1 for f in prev_findings
            if isinstance(f, dict)
            and isinstance(f.get("exception"), dict)
            and f["exception"].get("active")
            and not f["exception"].get("temp")
        )

        curr_total = len(curr_findings)
        curr_excepted = sum(
            1 for f in curr_findings
            if isinstance(f, dict)
            and isinstance(f.get("exception"), dict)
            and f["exception"].get("active")
        )

        # Count new findings (present in curr but not in prev by title normalization)
        prev_titles = {str(f.get("title", "")).strip().lower() for f in prev_findings if isinstance(f, dict)}
        new_count = sum(
            1 for f in curr_findings
            if isinstance(f, dict) and str(f.get("title", "")).strip().lower() not in prev_titles
        )

        zombie_count = len(zombies) if isinstance(zombies, list) else 0
        curr_score_str = str(curr_risk_score) if curr_risk_score is not None else "לא ידוע"

        zombie_lines = ""
        if zombie_count and isinstance(zombies, list):
            zombie_details = []
            for z in zombies[:5]:  # Cap at 5 to keep prompt concise
                if isinstance(z, dict):
                    title = (z.get("title") or "")[:80]
                    sev = (z.get("severity") or "").lower()
                    prev_status = z.get("prevStatus") or "נסגר/הוחרג"
                    zombie_details.append(f"  - [{sev.upper()}] {title} (מצב קודם: {prev_status})")
            if zombie_details:
                zombie_lines = "\nממצאי zombie (חזרו לאחר שנסגרו/הוחרגו):\n" + "\n".join(zombie_details)

        prompt = (
            f"ציון סיכון קודם: {prev_risk}\n"
            f"ציון סיכון נוכחי: {curr_score_str}\n"
            f"סה\"כ ממצאים קודם: {prev_total} (מתוכם מוחרגים: {prev_excepted})\n"
            f"סה\"כ ממצאים נוכחי: {curr_total} (מתוכם מוחרגים: {curr_excepted})\n"
            f"ממצאים חדשים שלא היו בדוח הקודם: {new_count}\n"
            f"ממצאי zombie שחזרו: {zombie_count}"
            + zombie_lines
        )

        return self._call_gemini(
            prompt=prompt,
            system_prompt=self.REGRESSION_TREND_SYSTEM_PROMPT,
            model=model,
            temperature=temperature,
            max_tokens=max_tokens,
            enable_fallback=True,
        )

    DIFF_SUMMARY_SYSTEM_PROMPT = (
        "You are a senior cloud security consultant writing a CSPM report comparison summary. "
        "You are given statistics comparing two product versions: counts of added/resolved/changed findings, "
        "and the change in risk score (with explicit direction and interpretation). "
        "Write a concise professional summary in 2-4 sentences explaining what changed. "
        "Rules:\n"
        "- Write in formal, professional Hebrew.\n"
        "- Keep technical terms in English (CSPM, IAM, S3, VPC, etc.).\n"
        "- Use natural language — don't just repeat the numbers verbatim.\n"
        "- The risk score change already indicates if it's an improvement or worsening — incorporate this naturally.\n"
        "- Mention key affected findings if sample titles are provided.\n"
        "- Return ONLY the summary paragraph. No headers, no markdown, no extra text."
    )

    def generate_diff_summary(
        self,
        added_count: int,
        resolved_count: int,
        changed_count: int,
        risk_delta: int | None,
        baseline_version: str,
        target_version: str,
        baseline_risk_score: int | None = None,
        target_risk_score: int | None = None,
        sample_titles: list[str] | None = None,
        model: str | None = None,
        temperature: float = 0.4,
        max_tokens: int = 2048,
    ) -> tuple[str, str]:
        """
        Generate a Hebrew narrative summary for a version diff.

        Args:
            added_count: Number of added findings
            resolved_count: Number of resolved findings
            changed_count: Number of changed findings
            risk_delta: Risk score change (positive = increased, negative = decreased, None = unknown)
            baseline_version: Baseline version string (e.g., "1.0")
            target_version: Target version string (e.g., "1.1")
            baseline_risk_score: Baseline version's risk score (optional, for clearer prompts)
            target_risk_score: Target version's risk score (optional, for clearer prompts)
            sample_titles: Optional list of finding titles to mention (max 5)
            model: Preferred Gemini model. Falls back on 429.
            temperature: Sampling temperature.
            max_tokens: Maximum output tokens.

        Returns:
            Tuple of (summary_text, model_used)

        Raises:
            RuntimeError: If all models fail or content is blocked.
        """
        # Build structured prompt with explicit risk score context
        # If we have actual scores, use them for maximum clarity
        if baseline_risk_score is not None and target_risk_score is not None:
            # Show actual scores + direction + interpretation
            if target_risk_score < baseline_risk_score:
                risk_change_str = f"מ-{baseline_risk_score} ל-{target_risk_score} (ירידה של {abs(risk_delta or 0)} נקודות - שיפור באבטחה)"
            elif target_risk_score > baseline_risk_score:
                risk_change_str = f"מ-{baseline_risk_score} ל-{target_risk_score} (עלייה של {risk_delta or 0} נקודות - החמרה באבטחה)"
            else:
                risk_change_str = f"{baseline_risk_score} (ללא שינוי - יציב)"
        else:
            # Fallback to delta-only (old behavior)
            risk_change_str = (
                f"ירד ב-{abs(risk_delta)} נקודות (שיפור באבטחה)" if risk_delta and risk_delta < 0
                else f"עלה ב-{risk_delta} נקודות (החמרה באבטחה)" if risk_delta and risk_delta > 0
                else "נשאר יציב" if risk_delta == 0
                else "לא ידוע"
            )

        prompt_lines = [
            f"גרסת בסיס: {baseline_version}",
            f"גרסה חדשה: {target_version}",
            f"ממצאים חדשים: {added_count}",
            f"ממצאים שנסגרו: {resolved_count}",
            f"ממצאים ששונו: {changed_count}",
            f"שינוי בציון סיכון: {risk_change_str}",
        ]

        # Add sample titles if provided (already capped and truncated by route)
        if sample_titles:
            prompt_lines.append("\nדוגמאות לממצאים שנוספו:")
            for i, title in enumerate(sample_titles, 1):
                prompt_lines.append(f"{i}. {title}")

        user_prompt = "\n".join(prompt_lines)

        return self._call_gemini(
            prompt=user_prompt,
            system_prompt=self.DIFF_SUMMARY_SYSTEM_PROMPT,
            model=model,
            temperature=temperature,
            max_tokens=max_tokens,
            enable_fallback=True,
        )

    def _call_gemini(
        self,
        prompt: str,
        system_prompt: str,
        model: Optional[str] = None,
        temperature: float = 0.4,
        max_tokens: int = 2048,
        enable_fallback: bool = False
    ) -> tuple[str, str]:
        """
        Internal method to call Gemini API with retry logic.

        Args:
            prompt: User prompt
            system_prompt: System instruction
            model: Model to use. If None, uses default_model.
            temperature: Sampling temperature
            max_tokens: Maximum output tokens
            enable_fallback: If True, try other models on 429 rate limit errors

        Returns:
            Tuple of (response_text, model_used)

        Raises:
            RuntimeError: If all attempts fail or content is blocked
        """
        # Determine models to try
        target_model = model or self.default_model

        if enable_fallback:
            # Try requested model first, then fall back to others.
            if target_model in self.models:
                models_to_try = [target_model]
                for m in self.models:
                    if m not in models_to_try:
                        models_to_try.append(m)
            else:
                # Requested model isn't in the whitelist (stale client, typo, etc.)
                # — fall back to the full whitelist instead of silently skipping
                # straight to whatever happens to be first in self.models without
                # any log trail.
                _log.warning(
                    "Requested model %r not in whitelist %s; using full fallback list",
                    target_model, self.models,
                )
                models_to_try = list(self.models)
        else:
            # Only try the requested model
            models_to_try = [target_model]

        # Payload structure
        payload_dict = {
            "contents": [{"parts": [{"text": prompt}]}],
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "generationConfig": {
                "temperature": temperature,
                "maxOutputTokens": max_tokens
            }
        }

        last_error: Optional[tuple[int, str]] = None

        for i, try_model in enumerate(models_to_try):
            if i > 0:
                _log.info("Gemini model fallback: %s → %s", models_to_try[i-1], try_model)

            # Retry logic for transient errors (network, timeout)
            for attempt in range(self.max_retries):
                try:
                    response_text = self._single_api_call(try_model, payload_dict)

                    if response_text:
                        if i > 0:
                            _log.info("Gemini success with fallback model: %s", try_model)
                        return response_text, try_model
                    else:
                        _log.info("Gemini %s: empty response, trying next model", try_model)
                        break  # Don't retry on empty response, go to next model

                except urllib.error.HTTPError as e:
                    error_body = e.read().decode("utf-8", errors="replace")
                    last_error = (e.code, error_body)

                    if e.code == 429:
                        # Rate limit - try next model immediately
                        _log.warning("Gemini %s: rate limited (429), trying next model", try_model)
                        break
                    elif e.code == 400:
                        # Bad request - check if content was blocked.
                        # Parse separately so a malformed (non-JSON) error body
                        # falls through to the generic 400 handler instead of
                        # leaking a JSONDecodeError to the caller.
                        try:
                            error_data = json.loads(error_body)
                        except json.JSONDecodeError:
                            error_data = None
                        if isinstance(error_data, dict):
                            block_reason = error_data.get("error", {}).get("message", "")
                            if "blocked" in block_reason.lower():
                                raise RuntimeError(f"Content blocked: {block_reason}")
                        # Other 400 errors - don't retry
                        raise RuntimeError(f"API error {e.code}: {error_body}")
                    elif e.code >= 500:
                        # Server error - retry same model
                        if attempt < self.max_retries - 1:
                            wait_time = (2 ** attempt) * 0.5  # Exponential backoff
                            time.sleep(wait_time)
                            continue
                        else:
                            break  # Move to next model after max retries
                    else:
                        # Other HTTP errors - don't retry
                        raise RuntimeError(f"API error {e.code}: {error_body}")

                except (urllib.error.URLError, TimeoutError) as e:
                    # Network/timeout error - retry same model
                    last_error = (0, str(e))
                    if attempt < self.max_retries - 1:
                        wait_time = (2 ** attempt) * 0.5
                        time.sleep(wait_time)
                        continue
                    else:
                        break  # Move to next model after max retries

                except Exception as e:
                    # Unexpected error
                    last_error = (0, str(e))
                    break

        # All models exhausted
        if last_error:
            code, details = last_error
            if code == 429:
                raise RuntimeError(f"All models rate limited. Last error: {details}")
            else:
                raise RuntimeError(f"All models failed (last error code: {code}): {details}")

        raise RuntimeError("No response from any model")

    DUPLICATE_DETECTION_SYSTEM_PROMPT = (
        "You are a cybersecurity expert analyzing cloud security findings for duplicates. "
        "Given pairs of security findings, determine how similar each pair is. "
        "Two findings are similar if they describe the same underlying security issue, "
        "even if they use different wording or have slightly different technical details.\n\n"
        "Rules:\n"
        "- Focus on the core security issue, not the exact wording\n"
        "- Consider findings as duplicates if they:\n"
        "  * Address the same security control or misconfiguration\n"
        "  * Have the same root cause\n"
        "  * Require the same remediation approach\n"
        "- Return a similarity score from 0.0 to 1.0 for each pair:\n"
        "  * 1.0 = exact duplicates (same issue)\n"
        "  * 0.7-0.9 = very similar (minor wording differences)\n"
        "  * 0.4-0.6 = related but distinct issues\n"
        "  * 0.0-0.3 = completely different issues\n"
        "- Respond with ONLY a JSON array of objects, each with 'pairIndex' (integer) and 'similarity' (float).\n"
        "- Example response: [{\"pairIndex\": 0, \"similarity\": 0.92}, {\"pairIndex\": 1, \"similarity\": 0.15}]"
    )

    # Hard cap on candidate pairs analysed per request (audit M9): 2000 pairs / 20 per call = at most 100 Gemini calls.
    MAX_DUPLICATE_PAIRS = 2000

    @staticmethod
    def count_duplicate_candidate_pairs(findings: list, limit_per_category: int | None = None) -> int:
        """How many same-category pairs detect_duplicate_findings would build (before any max_pairs cut)."""
        counts: dict[str, int] = {}
        for f in findings or []:
            if isinstance(f, dict):
                cat = str(f.get("category", "")).strip() or "Uncategorized"
                counts[cat] = counts.get(cat, 0) + 1
        total = 0
        for n in counts.values():
            if limit_per_category:
                n = min(n, limit_per_category)
            total += n * (n - 1) // 2
        return total

    def detect_duplicate_findings(
        self,
        findings: list[dict],
        limit_per_category: int | None = None,
        model: str | None = None,
        temperature: float = 0.2,
        batch_size: int = 20,
        max_pairs: int | None = None,
    ) -> tuple[list[dict], list[str]]:
        """
        Detect duplicate findings using AI-powered similarity analysis.

        Findings are grouped by category and only compared within the same category.
        Pairs are sent to Gemini in batches for efficiency.

        Args:
            findings: List of finding dicts with id, title, description, category fields
            limit_per_category: Optional limit of findings per category (for large products)
            model: Preferred model. Falls back on 429.
            temperature: Sampling temperature (lower = more deterministic)
            batch_size: Number of pairs to send per API call (default 20)
            max_pairs: Optional hard cap on the pairs analysed; the first ``max_pairs`` are processed, the rest dropped

        Returns:
            Tuple of (pairs, warnings) where:
            - pairs: List of dicts with findingId1, findingId2, similarity (sorted by similarity DESC)
            - warnings: List of warning strings for partial failures or limits applied

        Raises:
            ValueError: If findings list is empty or invalid
        """
        if not findings or not isinstance(findings, list):
            raise ValueError("Findings must be a non-empty list")

        warnings: list[str] = []

        # Group findings by category
        by_category: dict[str, list[dict]] = {}
        for f in findings:
            if not isinstance(f, dict):
                continue
            cat = str(f.get("category", "")).strip() or "Uncategorized"
            if cat not in by_category:
                by_category[cat] = []
            by_category[cat].append(f)

        # Apply per-category limit if specified
        if limit_per_category:
            for cat, cat_findings in by_category.items():
                if len(cat_findings) > limit_per_category:
                    original_count = len(cat_findings)
                    by_category[cat] = cat_findings[:limit_per_category]
                    warnings.append(
                        f"Analysis limited to first {limit_per_category} findings in {cat} ({original_count} total)"
                    )

        # Generate pairs within each category
        all_pairs: list[tuple[dict, dict]] = []
        for cat, cat_findings in by_category.items():
            if len(cat_findings) < 2:
                # Skip categories with <2 findings
                continue
            # Generate all combinations (not permutations)
            for i in range(len(cat_findings)):
                for j in range(i + 1, len(cat_findings)):
                    all_pairs.append((cat_findings[i], cat_findings[j]))

        if not all_pairs:
            # No pairs to analyze
            return [], warnings

        if max_pairs is not None and len(all_pairs) > max_pairs:
            warnings.append(f"Analysis truncated to the first {max_pairs} of {len(all_pairs)} candidate pairs")
            all_pairs = all_pairs[:max_pairs]

        # Process pairs in batches
        result_pairs: list[dict] = []
        failed_batches = 0

        for batch_start in range(0, len(all_pairs), batch_size):
            batch_pairs = all_pairs[batch_start : batch_start + batch_size]

            # Build structured prompt for this batch
            batch_data = []
            for idx, (f1, f2) in enumerate(batch_pairs):
                batch_data.append({
                    "pairIndex": idx,
                    "finding1": {
                        "title": str(f1.get("title", ""))[:200],
                        "description": str(f1.get("description", ""))[:500],
                    },
                    "finding2": {
                        "title": str(f2.get("title", ""))[:200],
                        "description": str(f2.get("description", ""))[:500],
                    }
                })

            user_prompt = json.dumps(batch_data, ensure_ascii=False)

            try:
                response_text, _ = self._call_gemini(
                    prompt=user_prompt,
                    system_prompt=self.DUPLICATE_DETECTION_SYSTEM_PROMPT,
                    model=model,
                    temperature=temperature,
                    max_tokens=4096,
                    enable_fallback=True  # Enable fallback for critical duplicate detection
                )

                # Parse response
                try:
                    # Strip markdown code fences that Gemini 2.5 models add
                    cleaned_text = re.sub(r'^```json?\s*|\s*```$', '', response_text.strip(), flags=re.MULTILINE)
                    scores = json.loads(cleaned_text)
                    if not isinstance(scores, list):
                        _log.warning("Gemini returned non-list for duplicate detection batch")
                        failed_batches += 1
                        continue

                    # Map scores back to finding IDs
                    for score_obj in scores:
                        if not isinstance(score_obj, dict):
                            continue
                        pair_idx = score_obj.get("pairIndex")
                        similarity = score_obj.get("similarity")

                        if not isinstance(pair_idx, int) or not isinstance(similarity, (int, float)):
                            continue
                        if pair_idx < 0 or pair_idx >= len(batch_pairs):
                            continue

                        f1, f2 = batch_pairs[pair_idx]
                        result_pairs.append({
                            "findingId1": f1.get("id"),
                            "findingId2": f2.get("id"),
                            "similarity": float(similarity)
                        })

                except json.JSONDecodeError:
                    _log.warning("Failed to parse Gemini response as JSON for duplicate detection")
                    failed_batches += 1
                    continue

            except RuntimeError as e:
                _log.warning("Gemini API call failed for duplicate detection batch: %s", str(e))
                failed_batches += 1
                continue

        # Add warning if some batches failed
        if failed_batches > 0:
            total_failed_pairs = min(failed_batches * batch_size, len(all_pairs))
            warnings.append(f"{total_failed_pairs} pairs failed Gemini API call after 3 retries")

        # Filter to only pairs with similarity >= 0.85
        filtered_pairs = [p for p in result_pairs if p["similarity"] >= 0.85]

        # Sort by similarity DESC
        filtered_pairs.sort(key=lambda p: p["similarity"], reverse=True)

        return filtered_pairs, warnings

    def _single_api_call(self, model: str, payload_dict: dict) -> str:
        """
        Make a single API call to Gemini.

        Args:
            model: Model name
            payload_dict: Request payload dictionary

        Returns:
            Response text from the model

        Raises:
            urllib.error.HTTPError: On HTTP errors
            urllib.error.URLError: On network errors
            RuntimeError: If response format is invalid or content is blocked
        """
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model}:generateContent"
        )

        payload = json.dumps(payload_dict).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=payload,
            headers={"Content-Type": "application/json", "x-goog-api-key": self.api_key},
            method="POST",
        )

        with urllib.request.urlopen(req, timeout=self.timeout) as resp:
            result = json.loads(resp.read().decode("utf-8"))

        # Parse response
        candidates = result.get("candidates", [])

        if not candidates:
            # Check if content was blocked
            block_reason = result.get("promptFeedback", {}).get("blockReason", "")
            if block_reason:
                raise RuntimeError(f"Content blocked: {block_reason}")
            return ""

        parts = candidates[0].get("content", {}).get("parts", [])
        if not parts:
            return ""

        return parts[0].get("text", "").strip()
