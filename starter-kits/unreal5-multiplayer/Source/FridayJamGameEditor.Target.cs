using UnrealBuildTool;

public class FridayJamGameEditorTarget : TargetRules
{
    public FridayJamGameEditorTarget(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Editor;
        DefaultBuildSettings = BuildSettingsVersion.V5;
        IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_4;
        ExtraModuleNames.Add("FridayJamGame");
    }
}
