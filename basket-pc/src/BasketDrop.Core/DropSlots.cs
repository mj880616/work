using System.Text;

namespace BasketDrop;

/// <summary>
/// PC-끌어놓기세칸(사용자 결정 2026-11-30 시안 가, docs/design/approved/pc-drop-three-slots.md): while something is dragged over a
/// drop box (desktop tile, screen-corner box) the box shows three stacked rows [노트] [잡동사니] [잊지 말기]; the row under the
/// mouse is highlighted and the row it is dropped on is where it goes. Pure rules here, drawn by the app.
/// </summary>
public static class DropSlots
{
    /// <summary>Top to bottom.</summary>
    public static readonly IReadOnlyList<DropDest> Order = new[] { DropDest.Note, DropDest.Junk, DropDest.Forget };

    /// <summary>The row at <paramref name="y"/> inside an area <paramref name="height"/> pixels high (rows are equal thirds).</summary>
    public static DropDest At(int y, int height)
    {
        if (height <= 0) return Order[0];
        var at = Math.Clamp(y, 0, height - 1);
        // Same bounds as Row, so the hit row and the drawn row never differ by a rounding pixel.
        foreach (var dest in Order)
        {
            var (top, h) = Row(dest, height);
            if (at < top + h) return dest;
        }
        return Order[^1];
    }

    /// <summary>Top and height of a row (the last row takes the rounding rest, so the three cover the area exactly).</summary>
    public static (int Top, int Height) Row(DropDest dest, int height)
    {
        var i = Index(dest);
        var top = height * i / 3;
        var bottom = height * (i + 1) / 3;
        return (top, bottom - top);
    }

    public static int Index(DropDest dest) => dest switch { DropDest.Note => 0, DropDest.Junk => 1, _ => 2 };
}

/// <summary>What a drop box shows: split into rows only while a drag that it accepts is over it.</summary>
public sealed class DropSlotState
{
    public bool Split { get; private set; }
    public DropDest? Hover { get; private set; }

    /// <summary>A drag came in (accepted or not). Returns true when the look changed.</summary>
    public bool Enter(bool accepted, int y, int height)
    {
        var before = (Split, Hover);
        Split = accepted;
        Hover = accepted ? DropSlots.At(y, height) : null;
        return before != (Split, Hover);
    }

    /// <summary>The drag moved. Returns true when the highlighted row changed.</summary>
    public bool Move(int y, int height)
    {
        if (!Split) return false;
        var next = DropSlots.At(y, height);
        if (next == Hover) return false;
        Hover = next;
        return true;
    }

    /// <summary>The drag left the box: back to the usual look.</summary>
    public bool Leave()
    {
        var changed = Split || Hover != null;
        Split = false;
        Hover = null;
        return changed;
    }

    /// <summary>Dropped at <paramref name="y"/>: where it goes (null when the drag was not accepted). The look goes back to usual.</summary>
    public DropDest? Drop(int y, int height)
    {
        var dest = Split ? DropSlots.At(y, height) : (DropDest?)null;
        Leave();
        return dest;
    }
}

/// <summary>Names made for what is sent: the .txt file of a text sent to 잡동사니, the title of a text sent to 노트.</summary>
public static class DropNames
{
    public const int NoteTitleMax = 200;
    private const int FileFrontMax = 30;

    /// <summary>First non-empty line without a heading mark, at most 200 letters (same rule as the web's noteTitleFromText).</summary>
    public static string NoteTitle(string text)
    {
        var line = FirstLine(text);
        if (line.StartsWith('#'))
        {
            var stripped = line.TrimStart('#');
            if (line.Length - stripped.Length <= 6 && stripped.Length > 0 && char.IsWhiteSpace(stripped[0])) line = stripped.Trim();
        }
        return Cut(line, NoteTitleMax).Trim();
    }

    /// <summary>"첫 줄 앞부분 yyyy-MM-dd.txt" (letters not allowed in a file name become spaces); "글 yyyy-MM-dd.txt" when there is none.</summary>
    public static string TextFileName(string text, DateTimeOffset now)
    {
        var invalid = new HashSet<char>(Path.GetInvalidFileNameChars()) { '<', '>', ':', '"', '/', '\\', '|', '?', '*' };
        var sb = new StringBuilder();
        foreach (var c in FirstLine(text)) sb.Append(invalid.Contains(c) || char.IsControl(c) ? ' ' : c);
        var front = Cut(string.Join(' ', sb.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries)), FileFrontMax).Trim().TrimEnd('.');
        return $"{(front.Length == 0 ? "글" : front)} {now:yyyy-MM-dd}.txt";
    }

    /// <summary>The 잊지 말기 line for files sent without letters: their names.</summary>
    public static string FileLine(IEnumerable<string> names) =>
        Cut(string.Join(", ", names), Limits.MaxTextChars);

    private static string FirstLine(string text) =>
        (text ?? "").Replace("\r\n", "\n").Replace('\r', '\n').Split('\n').Select(l => l.Trim()).FirstOrDefault(l => l.Length > 0) ?? "";

    /// <summary>Cuts by letters (text elements), never in the middle of a surrogate pair.</summary>
    private static string Cut(string s, int max)
    {
        var e = System.Globalization.StringInfo.GetTextElementEnumerator(s);
        var sb = new StringBuilder();
        var n = 0;
        while (e.MoveNext() && n < max) { sb.Append(e.GetTextElement()); n++; }
        return sb.ToString();
    }
}

/// <summary>PC-끌어놓기세칸: the words of the three rows and of the notice after sending (docs/design/ui-words.md).</summary>
public static class SlotWords
{
    public const string JunkDefault = "잡동사니";
    public const string ReceiveOff = "받는 폴더가 꺼져 있어요 · 자료실에서 켜 주세요";

    /// <summary>The row label; 잡동사니 is the receive folder's own name when it is known.</summary>
    public static string Label(DropDest dest, string? junkName) => dest switch
    {
        DropDest.Note => "노트",
        DropDest.Junk => string.IsNullOrWhiteSpace(junkName) ? JunkDefault : junkName.Trim(),
        _ => "잊지 말기",
    };

    /// <summary>"노트에 넣었어요" · "잡동사니에 넣었어요" · "잊지 말기에 넣었어요".</summary>
    public static string Placed(DropDest dest, string? junkName) => Label(dest, junkName) + "에 넣었어요";
}
