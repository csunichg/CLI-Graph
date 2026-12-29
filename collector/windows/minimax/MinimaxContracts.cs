// Narrow adapter contracts for pinned Agent Speed MiniMax normalization (MIT).
// No work-log storage or tool-input decoding, no other parser/database discovery.
using System.Text.Json;
namespace AgentSpeed.Core.Parsing {
 internal sealed record ParsedResponse(string Key,SourceKind Source,string AgentId,string? Model,long? StartMs,long EndMs,TokenCounts Tokens,bool Final=true,string? Provider=null) { public long? FirstMs {get;init;} }
}
namespace AgentSpeed.Core.Work {
 internal sealed record WorkAction;
 internal sealed record ToolCall(string Id,string Tool,ulong Digest);
 internal sealed record ToolOutcome(string Id,bool Failed);
 internal static class ActionDigest { public const ulong Empty=0; public static ulong ReadInput(ref Utf8JsonReader reader,ReadOnlySpan<byte> json)=>0; }
 internal sealed class WorkLog {
  public const int MaxActions=1;
  public WorkLog(int? limit){}
  public Action<WorkAction>? Completed {get;init;}
  public IReadOnlyList<WorkAction> Actions=>[];
  public bool Call(ToolCall call,long time,string? model,bool seeded)=>false;
  public void Outcome(ToolOutcome outcome,long time){}
 }
}
namespace AgentSpeed.Core.MinimaxCode {
 internal sealed record MinimaxCodeSession(string Id,string? ParentId,string? Workspace,string? Model,long? UpdatedMs);
 internal readonly record struct MinimaxCodeMessage(long Id,string? SessionId,string MsgId,string? TurnId,long? TimeMs,MinimaxCodeData? Data);
 internal sealed record MinimaxCodeToken(long Id,string SessionId,string? TurnId,string? Model,long Ts,MinimaxCodeCounts Counts);
 internal readonly record struct MinimaxCodeIngress(string? TurnId,string? SessionId,string? Status,long? CompletedMs);
 internal static class MinimaxCodePaths { internal static string? Trimmed(string? value){var s=value?.Trim(' ','\t','\r','\n','\v','\f');return string.IsNullOrEmpty(s)?null:s;} }
}
