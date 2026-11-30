using System.Text;
using BasketDrop.App;
using Xunit;

namespace BasketDrop.Tests;

/// <summary>
/// PC-끌어놓기세칸(사용자 결정 2026-11-30 시안 가, docs/design/approved/pc-drop-three-slots.md): a drag over a drop box splits it
/// into [노트] [잡동사니] [잊지 말기]; the row it is dropped on is where it goes, and a waiting item keeps that place.
/// </summary>
public class DropSlotTests
{
    // A JWT-shaped fake whose "sub" is a made-up id. It is not a real credential.
    private static readonly string FakeJwt = "h." + Convert.ToBase64String(Encoding.UTF8.GetBytes("{\"sub\":\"11111111-2222-3333-4444-555555555555\"}")).TrimEnd('=') + ".s";
    private const string NoteId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

    [Theory]
    [InlineData(0, DropDest.Note)]
    [InlineData(29, DropDest.Note)]
    [InlineData(30, DropDest.Junk)]
    [InlineData(59, DropDest.Junk)]
    [InlineData(60, DropDest.Forget)]
    [InlineData(89, DropDest.Forget)]
    [InlineData(-5, DropDest.Note)]
    [InlineData(500, DropDest.Forget)]
    public void The_row_under_the_mouse_is_the_destination(int y, DropDest expected)
    {
        Assert.Equal(expected, DropSlots.At(y, 90));
    }

    [Fact]
    public void The_three_rows_cover_the_box_exactly()
    {
        foreach (var h in new[] { 78, 90, 96, 100, 132, 199 })
        {
            var rows = DropSlots.Order.Select(d => DropSlots.Row(d, h)).ToList();
            Assert.Equal(0, rows[0].Top);
            Assert.Equal(rows[0].Top + rows[0].Height, rows[1].Top);
            Assert.Equal(rows[1].Top + rows[1].Height, rows[2].Top);
            Assert.Equal(h, rows[2].Top + rows[2].Height);
            for (var y = 0; y < h; y++)
            {
                var d = DropSlots.At(y, h);
                var (top, height) = DropSlots.Row(d, h);
                Assert.InRange(y, top, top + height - 1);
            }
        }
    }

    [Fact]
    public void A_drag_splits_the_box_highlights_the_row_and_leaving_puts_it_back()
    {
        var s = new DropSlotState();
        Assert.False(s.Split);
        Assert.True(s.Enter(true, 10, 90));
        Assert.True(s.Split);
        Assert.Equal(DropDest.Note, s.Hover);
        Assert.False(s.Move(20, 90)); // same row: nothing to redraw
        Assert.True(s.Move(45, 90));
        Assert.Equal(DropDest.Junk, s.Hover);
        Assert.True(s.Move(80, 90));
        Assert.Equal(DropDest.Forget, s.Hover);
        Assert.True(s.Leave());
        Assert.False(s.Split);
        Assert.Null(s.Hover);
        Assert.False(s.Leave());
    }

    [Fact]
    public void A_drag_the_box_does_not_take_never_splits_it()
    {
        var s = new DropSlotState();
        Assert.False(s.Enter(false, 10, 90));
        Assert.False(s.Split);
        Assert.False(s.Move(50, 90));
        Assert.Null(s.Drop(50, 90));
    }

    [Theory]
    [InlineData(5, DropDest.Note)]
    [InlineData(45, DropDest.Junk)]
    [InlineData(85, DropDest.Forget)]
    public void The_row_it_is_dropped_on_is_where_it_goes(int y, DropDest expected)
    {
        var s = new DropSlotState();
        s.Enter(true, 0, 90);
        Assert.Equal(expected, s.Drop(y, 90));
        Assert.False(s.Split); // back to the usual look after the drop
    }

    [Fact]
    public void Names_for_the_text_file_and_the_note_title()
    {
        var day = new DateTimeOffset(2026, 11, 30, 12, 0, 0, TimeSpan.FromHours(9));
        Assert.Equal("회의 메모 2026-11-30.txt", DropNames.TextFileName("\n  회의 메모\n둘째 줄", day));
        Assert.Equal("a b c 2026-11-30.txt", DropNames.TextFileName("a/b:c?", day));
        Assert.Equal("글 2026-11-30.txt", DropNames.TextFileName("  \n ", day));
        Assert.Equal(30 + " 2026-11-30.txt".Length, DropNames.TextFileName(new string('가', 80), day).Length);
        Assert.Equal("제목", DropNames.NoteTitle("## 제목\n본문"));
        Assert.Equal("#태그", DropNames.NoteTitle("#태그"));
        Assert.Equal(200, DropNames.NoteTitle(new string('나', 300)).Length);
    }

    // ---- 6 ways (text / file × three places) against a fake server, through the real queue and HTTP code ----

    private sealed class Rig : IDisposable
    {
        public TempDir Dir = new();
        public QueueStore Store;
        public HistoryStore History;
        public DropService Drop;
        public FakeServer Server;
        public HttpBasketApi Api;

        public Rig(Func<Captured, Reply>? reply = null)
        {
            Store = new QueueStore(Dir.Sub("queue"));
            History = new HistoryStore(Dir.Sub("history.json"));
            Drop = new DropService(Store, History, () => new DateTimeOffset(2026, 11, 30, 12, 0, 0, TimeSpan.FromHours(9)));
            Server = new FakeServer(reply ?? Answer);
            Api = new HttpBasketApi(Server.BaseUrl);
        }

        public static Reply Answer(Captured req)
        {
            if (req.RequestLine.StartsWith("GET /rest/v1/app_workspace_members")) return new Reply { Body = "[{\"workspace_id\":\"ws-1\"}]" };
            if (req.RequestLine.StartsWith("POST /rest/v1/app_notes")) return new Reply { Status = 201, Body = "" };
            if (req.RequestLine.StartsWith("POST /functions/v1/basket-files"))
                return new Reply { Body = "{\"ok\":true,\"note_id\":\"" + NoteId + "\",\"attachments\":[{\"drive_file_id\":\"x\"}]}" };
            if (req.RequestLine.StartsWith("POST /functions/v1/library-files"))
                return new Reply { Body = "{\"ok\":true,\"document\":{\"id\":\"" + Guid.NewGuid() + "\"}}" };
            return new Reply { Status = 404, Body = "{}" };
        }

        public IReadOnlyList<QueueItem> Enqueue(DropDest? slot, string text, params string[] names)
        {
            var sources = names.Select(n => DropSource.FromPath(Dir.WriteFile(n, "content of " + n))).ToList();
            return Drop.Commit(Drop.Inspect(sources, text), slot);
        }

        public async Task<List<ItemFinished>> Run()
        {
            var p = new QueueProcessor(Store, History, Api, new FixedAuth(FakeJwt));
            var done = new List<ItemFinished>();
            p.Finished += done.Add;
            await p.RunOnceAsync(default);
            return done;
        }

        public List<(string Line, string Body)> Writes() =>
            Server.Requests.Where(q => q.RequestLine.StartsWith("POST")).Select(q => (q.RequestLine, Encoding.UTF8.GetString(q.Body))).ToList();

        public void Dispose()
        {
            Api.Dispose();
            Server.Dispose();
            Dir.Dispose();
        }
    }

    [Fact]
    public async Task Text_to_note_inserts_a_note_with_a_title()
    {
        using var r = new Rig();
        r.Enqueue(DropDest.Note, "# 회의 메모\n둘째 줄");
        var done = await r.Run();
        var (line, body) = Assert.Single(r.Writes());
        Assert.StartsWith("POST /rest/v1/app_notes ", line);
        using var json = System.Text.Json.JsonDocument.Parse(body);
        Assert.Equal("note", json.RootElement.GetProperty("kind").GetString());
        Assert.Equal("회의 메모", json.RootElement.GetProperty("title").GetString());
        Assert.Equal(DropDest.Note, Assert.Single(done).Dest);
    }

    [Fact]
    public async Task Text_to_forget_inserts_the_same_line_as_always()
    {
        using var r = new Rig();
        r.Enqueue(DropDest.Forget, "잊지 말 것");
        var done = await r.Run();
        var (line, body) = Assert.Single(r.Writes());
        Assert.StartsWith("POST /rest/v1/app_notes ", line);
        using var json = System.Text.Json.JsonDocument.Parse(body);
        Assert.False(json.RootElement.TryGetProperty("kind", out _));
        Assert.False(json.RootElement.TryGetProperty("title", out _));
        Assert.Equal("잊지 말 것", json.RootElement.GetProperty("raw_text").GetString());
        Assert.Equal(DropDest.Forget, Assert.Single(done).Dest);
    }

    [Fact]
    public async Task Text_to_junk_becomes_a_txt_file_in_the_receive_folder()
    {
        using var r = new Rig();
        var item = Assert.Single(r.Enqueue(DropDest.Junk, "회의 메모\n둘째 줄"));
        Assert.Equal("회의 메모 2026-11-30.txt", Assert.Single(item.Files).DisplayName);
        Assert.Equal("", item.RawText);
        var done = await r.Run();
        var (line, body) = Assert.Single(r.Writes());
        Assert.StartsWith("POST /functions/v1/library-files ", line);
        Assert.Contains("filename=\"회의 메모 2026-11-30.txt\"", body);
        Assert.Contains("name=receive", body);
        Assert.Contains("required", body);
        Assert.Contains("회의 메모\n둘째 줄", body);
        Assert.Equal(DropDest.Junk, Assert.Single(done).Dest);
    }

    [Fact]
    public async Task File_to_note_asks_basket_files_for_a_new_note()
    {
        using var r = new Rig();
        r.Enqueue(DropDest.Note, "", "a.pdf", "b.pdf");
        await r.Run();
        var writes = r.Writes();
        Assert.Equal(2, writes.Count);
        Assert.All(writes, w => Assert.StartsWith("POST /functions/v1/basket-files ", w.Line));
        Assert.Contains("name=dest", writes[0].Body);
        Assert.Contains("note", writes[0].Body);
        Assert.DoesNotContain("name=note_id", writes[0].Body);
        // The second file joins the note the first one made; it carries no destination.
        Assert.Contains("name=note_id", writes[1].Body);
        Assert.DoesNotContain("name=dest", writes[1].Body);
    }

    [Fact]
    public async Task File_to_forget_is_a_line_with_the_file_names_and_the_file_on_it()
    {
        using var r = new Rig();
        var item = Assert.Single(r.Enqueue(DropDest.Forget, "", "a.pdf", "b.pdf"));
        Assert.Equal("a.pdf, b.pdf", item.RawText);
        await r.Run();
        var writes = r.Writes();
        Assert.Equal(2, writes.Count);
        Assert.All(writes, w => Assert.StartsWith("POST /functions/v1/basket-files ", w.Line));
        Assert.Contains("a.pdf, b.pdf", writes[0].Body);
        Assert.All(writes, w => Assert.DoesNotContain("name=dest", w.Body));
    }

    [Fact]
    public async Task File_to_junk_goes_to_the_library_one_by_one()
    {
        using var r = new Rig();
        r.Enqueue(DropDest.Junk, "", "a.pdf", "b.pdf");
        var done = await r.Run();
        var writes = r.Writes();
        Assert.Equal(2, writes.Count);
        Assert.All(writes, w => Assert.StartsWith("POST /functions/v1/library-files ", w.Line));
        Assert.All(writes, w => Assert.Contains("name=receive", w.Body));
        Assert.All(writes, w => Assert.DoesNotContain("name=note_id", w.Body));
        Assert.Equal(FinishKind.Sent, Assert.Single(done).Kind);
    }

    [Fact]
    public async Task A_click_or_the_input_window_keeps_sending_what_it_always_sent()
    {
        using var r = new Rig();
        var item = Assert.Single(r.Enqueue(null, "", "a.pdf"));
        Assert.Equal(DropDest.Forget, item.Dest);
        Assert.Equal("", item.RawText); // no file-name line: exactly as before
        await r.Run();
        var (line, body) = Assert.Single(r.Writes());
        Assert.StartsWith("POST /functions/v1/basket-files ", line);
        Assert.DoesNotContain("name=dest", body);
        Assert.DoesNotContain("name=raw_text", body);
    }

    [Fact]
    public async Task Receive_folder_off_is_a_refusal_the_user_sees()
    {
        using var r = new Rig(req => req.RequestLine.StartsWith("POST /functions/v1/library-files")
            ? new Reply { Status = 409, Body = "{\"code\":\"receive_folder_off\"}" }
            : Rig.Answer(req));
        r.Enqueue(DropDest.Junk, "", "a.pdf");
        var done = await r.Run();
        var f = Assert.Single(done);
        Assert.Equal(FinishKind.Rejected, f.Kind);
        Assert.Equal("receive_folder_off", f.Code);
        Assert.Equal(DropDest.Junk, f.Dest);
        Assert.Equal(ItemState.Rejected, r.Store.List().Single().State);
    }

    [Fact]
    public async Task A_waiting_item_remembers_where_it_goes_and_retries_there()
    {
        using var r = new Rig();
        var item = Assert.Single(r.Enqueue(DropDest.Note, "노트로 갈 글"));
        // Saved and read back like after a restart.
        var again = new QueueStore(r.Dir.Sub("queue")).List().Single();
        Assert.Equal(DropDest.Note, again.Dest);
        var offline = new FakeApi();
        offline.Script.Enqueue(new ApiResult(ApiOutcome.NotReached, "not_reached"));
        var p = new QueueProcessor(r.Store, r.History, offline, new FixedAuth(FakeJwt));
        await p.RunOnceAsync(default);
        Assert.Equal(ItemState.NotReached, r.Store.List().Single().State);
        Assert.Equal(DropDest.Note, r.Store.List().Single().Dest);
        await p.RunOnceAsync(default);
        Assert.Equal(new[] { DropDest.Note, DropDest.Note }, offline.NoteDests);
        Assert.Empty(r.Store.List());

        var junk = new FakeApi();
        junk.Script.Enqueue(new ApiResult(ApiOutcome.NotReached, "not_reached"));
        r.Enqueue(DropDest.Junk, "", "a.pdf");
        var pj = new QueueProcessor(r.Store, r.History, junk, new FixedAuth(FakeJwt));
        await pj.RunOnceAsync(default);
        await pj.RunOnceAsync(default);
        Assert.Equal(2, junk.LibraryUploads.Count);
        Assert.Empty(junk.Uploads);
        Assert.Empty(r.Store.List());
    }

    [Fact]
    public void An_item_saved_by_an_older_version_goes_where_it_always_went()
    {
        using var dir = new TempDir();
        var store = new QueueStore(dir.Sub("queue"));
        var id = Guid.NewGuid();
        Directory.CreateDirectory(store.ItemDir(id));
        File.WriteAllText(Path.Combine(store.ItemDir(id), "item.json"),
            "{\"Id\":\"" + id + "\",\"CreatedAt\":\"2026-11-29T10:00:00+09:00\",\"RawText\":\"옛 글\",\"Files\":[],\"State\":\"Pending\",\"NoteId\":\"" + Guid.NewGuid() + "\"}");
        Assert.Equal(DropDest.Forget, store.List().Single().Dest);
    }

    // ---- the file-pick window and the input window choose the place too (사용자 결정 2026-11-30 "누를 때마다 고르기") ----

    [Theory]
    [InlineData(null, DropDest.Forget)]
    [InlineData("Note", DropDest.Note)]
    [InlineData("Junk", DropDest.Junk)]
    [InlineData("Forget", DropDest.Forget)]
    [InlineData("1", DropDest.Forget)]
    [InlineData("note", DropDest.Forget)]
    public void The_button_chosen_first_is_the_place_used_last_or_forget(string? saved, DropDest expected)
    {
        Assert.Equal(expected, DestChoice.Initial(saved));
    }

    [Fact]
    public void The_place_used_last_is_kept_in_the_pc_settings_across_a_restart()
    {
        using var dir = new TempDir();
        var store = new SettingsStore(dir.Sub("settings.json"));
        var s = store.Load();
        Assert.Null(s.LastDest);
        Assert.True(DestChoice.Remember(s, DropDest.Junk));
        store.Save(s);
        var again = new SettingsStore(dir.Sub("settings.json")).Load();
        Assert.Equal(DropDest.Junk, DestChoice.Initial(again.LastDest));
        Assert.False(DestChoice.Remember(again, DropDest.Junk)); // nothing to save
        Assert.True(DestChoice.Remember(again, DropDest.Note));
        Assert.Equal(DropDest.Note, DestChoice.Initial(again.LastDest));
    }

    [Theory]
    [InlineData(DestKeyName.Enter, DropDest.Junk, true, DropDest.Junk)]
    [InlineData(DestKeyName.Space, DropDest.Note, true, DropDest.Note)]
    [InlineData(DestKeyName.Right, DropDest.Note, false, DropDest.Junk)]
    [InlineData(DestKeyName.Right, DropDest.Forget, false, DropDest.Forget)]
    [InlineData(DestKeyName.Left, DropDest.Junk, false, DropDest.Note)]
    [InlineData(DestKeyName.Left, DropDest.Note, false, DropDest.Note)]
    public void Keys_on_the_buttons_send_or_move(DestKeyName key, DropDest focused, bool send, DropDest dest)
    {
        Assert.Equal(new DestKey(send, dest), DestChoice.Key(key, focused));
    }

    [Fact]
    public void Other_keys_do_nothing_on_the_buttons()
    {
        Assert.Null(DestChoice.Key(DestKeyName.Other, DropDest.Junk));
    }

    [Fact]
    public void The_three_buttons_are_real_buttons_in_tab_order_with_the_drop_row_names()
    {
        using var picker = new DestPicker(DropDest.Junk, "받은 것");
        var buttons = picker.Buttons;
        Assert.Equal(new[] { "노트", "받은 것", "잊지 말기" }, buttons.Select(b => b.Text));
        Assert.Equal(new[] { 0, 1, 2 }, buttons.Select(b => b.TabIndex));
        Assert.All(buttons, b => Assert.True(b.TabStop)); // Tab and Shift+Tab move between them
        Assert.All(buttons, b => Assert.IsAssignableFrom<System.Windows.Forms.IButtonControl>(b)); // Space and Enter press them
        Assert.Equal(DropDest.Junk, picker.Chosen);
        Assert.Equal(TileArt.Navy, picker.ButtonOf(DropDest.Junk).BackColor); // the chosen one is filled
        Assert.Equal(TileArt.Paper, picker.ButtonOf(DropDest.Note).BackColor);
        Assert.Equal("노트로 보내기", buttons[0].AccessibleName);
        picker.Relabel(null);
        Assert.Equal(SlotWords.JunkDefault, picker.ButtonOf(DropDest.Junk).Text);
        var height = picker.Arrange(300, 144);
        Assert.Equal(CornerGeometry.Scale(24, 144), height);
        Assert.Equal(300, buttons[2].Right); // one row, the three cover the width
    }

    [Theory]
    [InlineData("pick", DropDest.Note)]
    [InlineData("pick", DropDest.Junk)]
    [InlineData("pick", DropDest.Forget)]
    [InlineData("paste", DropDest.Note)]
    [InlineData("paste", DropDest.Junk)]
    [InlineData("paste", DropDest.Forget)]
    public async Task The_button_pressed_in_either_window_is_where_the_server_request_goes(string window, DropDest dest)
    {
        using var r = new Rig();
        using var picker = new DestPicker(DropDest.Forget, null);
        // Both windows send what their pressed button says, through the same gate (Submit → Commit(plan, slot)).
        picker.Picked += d =>
        {
            if (window == "pick") r.Enqueue(d, "", "a.pdf");
            else r.Enqueue(d, "붙여 넣은 글\n둘째 줄");
        };
        picker.Press(dest);
        Assert.Equal(dest, picker.Chosen);
        var done = await r.Run();
        Assert.Equal(dest, Assert.Single(done).Dest); // the same notice words as a drop on that row
        var (line, body) = Assert.Single(r.Writes());
        switch (window, dest)
        {
            case ("pick", DropDest.Note):
                Assert.StartsWith("POST /functions/v1/basket-files ", line);
                Assert.Contains("name=dest", body);
                Assert.Contains("note", body);
                break;
            case ("pick", DropDest.Junk):
            case ("paste", DropDest.Junk):
                Assert.StartsWith("POST /functions/v1/library-files ", line);
                Assert.Contains("name=receive", body);
                break;
            case ("pick", DropDest.Forget):
                Assert.StartsWith("POST /functions/v1/basket-files ", line);
                Assert.DoesNotContain("name=dest", body);
                Assert.Contains("a.pdf", body); // the 잊지 말기 line is the file name, the file is on it
                break;
            case ("paste", DropDest.Note):
                Assert.StartsWith("POST /rest/v1/app_notes ", line);
                Assert.Contains("\"kind\":\"note\"", body);
                break;
            default:
                Assert.StartsWith("POST /rest/v1/app_notes ", line);
                Assert.DoesNotContain("\"kind\"", body);
                break;
        }
    }
}
