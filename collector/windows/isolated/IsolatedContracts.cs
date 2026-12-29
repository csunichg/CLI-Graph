// Narrow local adapter contracts corresponding to the pinned upstream enums.
// No account quota, network, messaging, or other vendor parser assemblies.
namespace AgentSpeed.Core;
public enum SourceKind { Codex=0, DeepSeek=3, Kimi=11, MinimaxCode=24 }
public enum AgentPhase { Generating, Tools, Idle }
