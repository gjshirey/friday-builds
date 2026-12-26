#include "JamCharacter.h"
#include "Net/UnrealNetwork.h"

AJamCharacter::AJamCharacter()
{
    bReplicates = true;
    SetReplicateMovement(true);
    DisplayName = TEXT("Player");
}

void AJamCharacter::ServerSetDisplayName_Implementation(const FString& NewName)
{
    DisplayName = NewName.Left(24);
}

void AJamCharacter::GetLifetimeReplicatedProps(TArray<FLifetimeProperty>& OutLifetimeProps) const
{
    Super::GetLifetimeReplicatedProps(OutLifetimeProps);
    DOREPLIFETIME(AJamCharacter, DisplayName);
}
