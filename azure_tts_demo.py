"""Small Azure Speech text-to-speech debugger using only the Python standard library.

PowerShell example:
    $env:AZURE_SPEECH_KEY = "your-key"
    $env:AZURE_SPEECH_REGION = "eastasia"
    python .\azure_tts_demo.py --text "你好，这是 Azure 语音合成测试。"
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path
from xml.sax.saxutils import escape, quoteattr


DEFAULT_VOICE = "zh-CN-XiaoxiaoNeural"
DEFAULT_FORMAT = "audio-24khz-48kbitrate-mono-mp3"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Generate speech with Azure AI Speech's REST API."
    )
    text_group = parser.add_mutually_exclusive_group()
    text_group.add_argument("--text", help="Text to synthesize.")
    text_group.add_argument(
        "--text-file",
        type=Path,
        help="UTF-8 text file to synthesize.",
    )
    parser.add_argument(
        "--voice",
        default=DEFAULT_VOICE,
        help=f"Azure voice name (default: {DEFAULT_VOICE}).",
    )
    parser.add_argument(
        "--language",
        help="BCP-47 language code. By default it is inferred from the voice name.",
    )
    parser.add_argument(
        "--style",
        help="Optional speaking style supported by the selected voice, e.g. cheerful.",
    )
    parser.add_argument(
        "--rate",
        default="0%",
        help="Speaking-rate change in SSML notation, e.g. -10%% or +15%%.",
    )
    parser.add_argument(
        "--pitch",
        default="0%",
        help="Pitch change in SSML notation, e.g. -5%% or +10%%.",
    )
    parser.add_argument(
        "--volume",
        default="default",
        help="SSML volume value, e.g. default, soft, loud, +10%%.",
    )
    parser.add_argument(
        "--format",
        default=DEFAULT_FORMAT,
        help=f"Azure output format (default: {DEFAULT_FORMAT}).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("azure_tts_output.mp3"),
        help="Output audio path (default: azure_tts_output.mp3).",
    )
    parser.add_argument(
        "--list-voices",
        action="store_true",
        help="List available voices instead of synthesizing audio.",
    )
    parser.add_argument(
        "--locale",
        default="zh-CN",
        help="Locale filter used with --list-voices; use 'all' for no filter.",
    )
    parser.add_argument(
        "--china",
        action="store_true",
        help="Use the Azure operated by 21Vianet domain (speech.azure.cn).",
    )
    parser.add_argument(
        "--endpoint",
        help=(
            "Override the TTS base endpoint, e.g. "
            "https://eastasia.tts.speech.microsoft.com."
        ),
    )
    parser.add_argument("--debug", action="store_true", help="Print request details.")
    return parser.parse_args()


def infer_language(voice: str) -> str:
    parts = voice.split("-")
    if len(parts) >= 2:
        return f"{parts[0]}-{parts[1]}"
    return "zh-CN"


def get_base_endpoint(args: argparse.Namespace) -> str:
    explicit_endpoint = args.endpoint or os.environ.get("AZURE_SPEECH_ENDPOINT")
    if explicit_endpoint:
        endpoint = explicit_endpoint.rstrip("/")
        for suffix in ("/cognitiveservices/v1", "/cognitiveservices/voices/list"):
            if endpoint.endswith(suffix):
                endpoint = endpoint[: -len(suffix)]
        return endpoint

    region = os.environ.get("AZURE_SPEECH_REGION")
    if not region:
        raise ValueError(
            "Set AZURE_SPEECH_REGION or pass --endpoint. "
            "Example: $env:AZURE_SPEECH_REGION = 'eastasia'"
        )
    domain = "tts.speech.azure.cn" if args.china else "tts.speech.microsoft.com"
    return f"https://{region}.{domain}"


def get_key() -> str:
    key = os.environ.get("AZURE_SPEECH_KEY")
    if not key:
        raise ValueError(
            "Set AZURE_SPEECH_KEY first. "
            "Example: $env:AZURE_SPEECH_KEY = 'your-key'"
        )
    return key


def build_ssml(args: argparse.Namespace, text: str) -> str:
    language = args.language or infer_language(args.voice)
    content = escape(text)
    prosody = (
        f"<prosody rate={quoteattr(args.rate)} pitch={quoteattr(args.pitch)} "
        f"volume={quoteattr(args.volume)}>{content}</prosody>"
    )
    if args.style:
        prosody = (
            f"<mstts:express-as style={quoteattr(args.style)}>"
            f"{prosody}</mstts:express-as>"
        )
    return (
        f"<speak version=\"1.0\" xml:lang={quoteattr(language)} "
        "xmlns:mstts=\"https://www.w3.org/2001/mstts\">"
        f"<voice name={quoteattr(args.voice)}>{prosody}</voice>"
        "</speak>"
    )


def request_bytes(
    url: str,
    key: str,
    *,
    method: str = "GET",
    data: bytes | None = None,
    output_format: str | None = None,
) -> bytes:
    headers = {
        "Ocp-Apim-Subscription-Key": key,
        "User-Agent": "DeskFlow-Azure-TTS-Debugger",
    }
    if data is not None:
        headers["Content-Type"] = "application/ssml+xml"
    if output_format:
        headers["X-Microsoft-OutputFormat"] = output_format

    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return response.read()
    except urllib.error.HTTPError as exc:
        details = exc.read().decode("utf-8", errors="replace").strip()
        message = f"Azure returned HTTP {exc.code} {exc.reason}"
        if details:
            message += f": {details}"
        raise RuntimeError(message) from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Could not connect to Azure: {exc.reason}") from exc


def list_voices(args: argparse.Namespace, endpoint: str, key: str) -> None:
    url = f"{endpoint}/cognitiveservices/voices/list"
    if args.debug:
        print(f"GET {url}", file=sys.stderr)
    payload = request_bytes(url, key)
    voices = json.loads(payload.decode("utf-8"))
    locale_filter = args.locale.casefold()
    if locale_filter != "all":
        voices = [
            voice
            for voice in voices
            if str(voice.get("Locale", "")).casefold() == locale_filter
        ]

    if not voices:
        print(f"No voices found for locale {args.locale!r}.")
        return
    for voice in voices:
        styles = voice.get("StyleList") or []
        styles_text = f" | styles: {', '.join(styles)}" if styles else ""
        print(
            f"{voice.get('ShortName', '?')} | {voice.get('Gender', '?')}"
            f" | {voice.get('LocalName', voice.get('DisplayName', '?'))}{styles_text}"
        )
    print(f"\n{len(voices)} voice(s)")


def load_text(args: argparse.Namespace) -> str:
    if args.text_file:
        try:
            text = args.text_file.read_text(encoding="utf-8")
        except OSError as exc:
            raise ValueError(f"Could not read {args.text_file}: {exc}") from exc
    else:
        text = args.text or "你好，这是 Azure 语音合成测试。"
    if not text.strip():
        raise ValueError("The input text is empty.")
    return text


def synthesize(args: argparse.Namespace, endpoint: str, key: str) -> None:
    text = load_text(args)
    ssml = build_ssml(args, text)
    url = f"{endpoint}/cognitiveservices/v1"
    if args.debug:
        print(f"POST {url}", file=sys.stderr)
        print(
            f"voice={args.voice}, format={args.format}, text_length={len(text)}",
            file=sys.stderr,
        )

    audio = request_bytes(
        url,
        key,
        method="POST",
        data=ssml.encode("utf-8"),
        output_format=args.format,
    )
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(audio)
    print(f"Saved {len(audio):,} bytes to {args.output.resolve()}")


def main() -> int:
    args = parse_args()
    try:
        endpoint = get_base_endpoint(args)
        key = get_key()
        if args.list_voices:
            list_voices(args, endpoint, key)
        else:
            synthesize(args, endpoint, key)
    except (ValueError, RuntimeError, json.JSONDecodeError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
