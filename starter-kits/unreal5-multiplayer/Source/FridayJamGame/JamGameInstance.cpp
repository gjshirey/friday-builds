#include "JamGameInstance.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "HAL/PlatformMisc.h"

void UJamGameInstance::HostListenServer(const FString& MapPath, int32 Port)
{
    const FString Options = FString::Printf(TEXT("listen?port=%d"), Port);
    UGameplayStatics::OpenLevel(this, FName(*MapPath), true, Options);
}

void UJamGameInstance::JoinByIPAddress(const FString& Address, int32 Port)
{
    APlayerController* PC = GetFirstLocalPlayerController();
    if (!PC) return;

    const FString CleanAddress = Address.TrimStartAndEnd().IsEmpty() ? TEXT("127.0.0.1") : Address.TrimStartAndEnd();
    const FString Target = CleanAddress.Contains(TEXT(":"))
        ? CleanAddress
        : FString::Printf(TEXT("%s:%d"), *CleanAddress, Port);

    PC->ClientTravel(Target, ETravelType::TRAVEL_Absolute);
}

void UJamGameInstance::TravelToMap(const FString& MapPath)
{
    if (UWorld* World = GetWorld())
    {
        World->ServerTravel(MapPath + TEXT("?listen"));
    }
}

bool UJamGameInstance::TryAutoConnectFromLauncher(const FString& DefaultHostMap)
{
    FString JoinTarget;
    if (FParse::Value(FCommandLine::Get(), TEXT("-FridayJoin="), JoinTarget) && !JoinTarget.IsEmpty())
    {
        JoinByIPAddress(JoinTarget);
        return true;
    }

    const FString EnvMode = FPlatformMisc::GetEnvironmentVariable(TEXT("FRIDAY_BUILDS_MODE"));
    const FString EnvAddr = FPlatformMisc::GetEnvironmentVariable(TEXT("FRIDAY_BUILDS_JOIN_ADDRESS"));
    const FString EnvPort = FPlatformMisc::GetEnvironmentVariable(TEXT("FRIDAY_BUILDS_JOIN_PORT"));
    const int32 Port = EnvPort.IsEmpty() ? 7777 : FCString::Atoi(*EnvPort);

    if (EnvMode.Equals(TEXT("join"), ESearchCase::IgnoreCase) && !EnvAddr.IsEmpty())
    {
        JoinByIPAddress(EnvAddr, Port);
        return true;
    }
    if (EnvMode.Equals(TEXT("host"), ESearchCase::IgnoreCase) || FParse::Param(FCommandLine::Get(), TEXT("host")))
    {
        HostListenServer(DefaultHostMap, Port);
        return true;
    }
    return false;
}
