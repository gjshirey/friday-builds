#include "JamGameInstance.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "Kismet/GameplayStatics.h"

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
